import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import http from 'node:http'
import { createRuntime } from '../index.js'
import { createUiHandler, UI_ROUTE_PATH } from '../lib/ui-routes.js'

/**
 * Route tests without any server: fake req/res doubles. The handler is
 * exercised exactly the way the host webServer calls it: (req, res, peer).
 * The routes only read the runtime's in-memory state and run configured
 * hooks — there is no outbound call to mock.
 */

const OWNER = { principal: { kind: 'owner' } }
const GUEST = { principal: { kind: 'guest' } }

/** Minimal ServerResponse double: records status, headers and the body. */
function fakeRes() {
  const res = {
    statusCode: undefined,
    headers: undefined,
    bodyText: '',
    writeHead(status, headers) {
      res.statusCode = status
      res.headers = headers
      return res
    },
    end(chunk) {
      if (chunk !== undefined) res.bodyText += String(chunk)
      return res
    },
    json() {
      return JSON.parse(res.bodyText)
    },
  }
  return res
}

/** Minimal IncomingMessage double: an emitter the handler reads body from. */
function fakeReq({ method = 'GET', url = `${UI_ROUTE_PATH}/status`, body = '' } = {}) {
  const req = new EventEmitter()
  req.method = method
  req.url = url
  req.headers = {}
  req.deliver = () => {
    if (body !== '') req.emit('data', Buffer.from(body))
    req.emit('end')
  }
  return req
}

/** Drive handler + body delivery; resolves once the handler finished. */
async function call(handler, reqOptions, ...peerArgs) {
  const peer = peerArgs.length === 0 ? OWNER : peerArgs[0]
  const req = fakeReq(reqOptions)
  const res = fakeRes()
  const pending = handler(req, res, peer)
  req.deliver()
  await pending
  return res
}

function makeRuntime(overrides = {}) {
  return createRuntime({}, {
    hooks: [
      { name: 'ok-hook', events: ['turn-complete'], runtime: 'shell', script: 'echo hello' },
      { name: 'fail-hook', events: ['turn-error'], runtime: 'shell', script: 'echo boom >&2; exit 3' },
      { name: 'chatty-hook', events: ['turn-complete'], runtime: 'shell', script: 'printf "x%.0s" $(seq 1 500)' },
    ],
    ...overrides,
  })
}

test('routes: every non-owner peer is rejected with 403', async () => {
  const runtime = makeRuntime()
  const handler = createUiHandler(runtime)

  for (const peer of [undefined, null, {}, GUEST, { principal: {} }]) {
    for (const reqOptions of [
      { url: `${UI_ROUTE_PATH}/status` },
      { method: 'POST', url: `${UI_ROUTE_PATH}/test`, body: '{"hook":"ok-hook"}' },
    ]) {
      const res = await call(handler, reqOptions, peer)
      assert.equal(res.statusCode, 403, `peer ${JSON.stringify(peer)} on ${reqOptions.url} must be 403`)
      assert.deepEqual(res.json(), { ok: false, error: 'forbidden' })
    }
  }
})

test('routes: GET /status returns the config summary and the ring buffer', async () => {
  const runtime = makeRuntime()
  const handler = createUiHandler(runtime)

  const res = await call(handler, { url: `${UI_ROUTE_PATH}/status` })
  assert.equal(res.statusCode, 200)
  assert.equal(res.headers['Content-Type'], 'application/json; charset=utf-8')
  assert.equal(res.headers['Cache-Control'], 'no-store')

  const body = res.json()
  assert.equal(body.ok, true)
  // Exact shape: the panel renders these four fields and nothing else.
  assert.deepEqual(Object.keys(body).sort(), ['config', 'ok', 'recent', 'recentVersion'])
  assert.deepEqual(Object.keys(body.config).sort(), ['enabled', 'hooks', 'interpreters', 'timeoutMs'])
  assert.equal(body.config.enabled, true)
  assert.equal(body.config.timeoutMs, 20_000)
  assert.deepEqual(body.config.interpreters, { python: 'python3', shell: '/bin/bash' })
  assert.equal(body.config.hooks.length, 3)
  const okHook = body.config.hooks.find(hook => hook.name === 'ok-hook')
  assert.deepEqual(okHook.events, ['turn-complete'])
  assert.equal(okHook.runtime, 'shell')
  assert.equal(okHook.enabled, true)
  assert.equal(okHook.scriptPreview, 'echo hello')
  // No full script bodies leak: the preview is what the panel shows.
  for (const hook of body.config.hooks) {
    assert.deepEqual(Object.keys(hook).sort(), ['enabled', 'events', 'name', 'runtime', 'scriptPreview', 'timeoutMs'])
  }

  assert.deepEqual(body.recent, [])
  assert.equal(body.recentVersion, 0)
})

test('routes: POST /test runs the hook, records the run and returns it', async () => {
  const runtime = makeRuntime()
  const handler = createUiHandler(runtime)

  const res = await call(handler, {
    method: 'POST',
    url: `${UI_ROUTE_PATH}/test`,
    body: JSON.stringify({ hook: 'ok-hook' }),
  })
  assert.equal(res.statusCode, 200)
  const body = res.json()
  assert.equal(body.ok, true)
  assert.equal(body.run.hook, 'ok-hook')
  assert.equal(body.run.event, 'test')
  assert.equal(body.run.ok, true)
  assert.equal(body.run.code, 0)
  assert.equal(body.run.stdoutTail, 'hello\n')
  assert.equal(body.run.timedOut, false)
  assert.ok(body.run.durationMs >= 0)

  // The test run must land in the ring buffer like any real run.
  assert.equal(runtime.recentVersion, 1)
  assert.equal(runtime.recent().length, 1)
  assert.equal(runtime.recent()[0].hook, 'ok-hook')
})

test('routes: POST /test of a failing hook reports the failure and clipped stderr', async () => {
  const runtime = makeRuntime({
    hooks: [{
      name: 'noisy',
      events: ['turn-complete'],
      runtime: 'shell',
      script: 'printf "e%.0s" $(seq 1 900) >&2; exit 7',
    }],
  })
  const handler = createUiHandler(runtime)

  const res = await call(handler, {
    method: 'POST',
    url: `${UI_ROUTE_PATH}/test`,
    body: JSON.stringify({ hook: 'noisy' }),
  })
  assert.equal(res.statusCode, 200)
  const body = res.json()
  assert.equal(body.ok, true)
  assert.equal(body.run.ok, false)
  assert.equal(body.run.code, 7)
  assert.ok(body.run.stderrTail.length <= 300, 'stderr must stay clipped to 300 chars')
  assert.match(body.run.stderrTail, /e/)
})

test('routes: POST /test with an unknown hook or bad body is rejected', async () => {
  const runtime = makeRuntime()
  const handler = createUiHandler(runtime)

  const unknown = await call(handler, {
    method: 'POST',
    url: `${UI_ROUTE_PATH}/test`,
    body: JSON.stringify({ hook: 'ghost' }),
  })
  assert.equal(unknown.statusCode, 404)
  assert.deepEqual(unknown.json(), { ok: false, error: 'unknown hook' })

  const missing = await call(handler, {
    method: 'POST',
    url: `${UI_ROUTE_PATH}/test`,
    body: '{}',
  })
  assert.equal(missing.statusCode, 400)
  assert.match(missing.json().error, /hook/)

  const badJson = await call(handler, {
    method: 'POST',
    url: `${UI_ROUTE_PATH}/test`,
    body: 'not json',
  })
  assert.equal(badJson.statusCode, 400)
  assert.equal(badJson.json().ok, false)
})

test('routes: method mismatch, unknown paths and oversized bodies are handled', async () => {
  const runtime = makeRuntime()
  const handler = createUiHandler(runtime)

  const wrongMethod = await call(handler, {
    method: 'POST',
    url: `${UI_ROUTE_PATH}/status`,
    body: '{}',
  })
  assert.equal(wrongMethod.statusCode, 405)

  const unknownPath = await call(handler, { url: `${UI_ROUTE_PATH}/nope` })
  assert.equal(unknownPath.statusCode, 404)

  const oversized = await call(handler, {
    method: 'POST',
    url: `${UI_ROUTE_PATH}/test`,
    body: 'x'.repeat(16 * 1024 + 1),
  })
  assert.equal(oversized.statusCode, 413)
  assert.deepEqual(oversized.json(), { ok: false, error: 'body too large' })
})

test('integration: real node:http round-trip for /status and /test', async () => {
  const runtime = createRuntime({}, {
    hooks: [{ name: 'echo', events: ['turn-complete'], runtime: 'shell', script: 'echo hi' }],
  })
  const handler = createUiHandler(runtime)

  const panel = http.createServer((request, response) => {
    handler(request, response, OWNER)
  })
  await new Promise(resolve => panel.listen(0, '127.0.0.1', resolve))
  try {
    const base = `http://127.0.0.1:${panel.address().port}${UI_ROUTE_PATH}`

    const statusRes = await fetch(`${base}/status`)
    assert.equal(statusRes.status, 200)
    const status = await statusRes.json()
    assert.equal(status.ok, true)
    assert.equal(status.config.hooks[0].name, 'echo')
    assert.equal(status.recentVersion, 0)

    const testRes = await fetch(`${base}/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hook: 'echo' }),
    })
    assert.equal(testRes.status, 200)
    const testBody = await testRes.json()
    assert.equal(testBody.ok, true)
    assert.equal(testBody.run.ok, true)
    assert.equal(testBody.run.stdoutTail, 'hi\n')
    assert.equal(runtime.recentVersion, 1)

    // A non-owner peer over real http stays rejected.
    const forbiddenRes = await fetch(`${base}/status`, {
      headers: { Cookie: 'not-a-real-session' },
    })
    // The double host passes OWNER unconditionally, so instead assert the
    // peer check directly: a guest peer must be rejected.
    assert.equal(forbiddenRes.status, 200, 'the panel server in this test always passes the owner peer')
    const guestRes = await call(createUiHandler(runtime), { url: `${UI_ROUTE_PATH}/status` }, GUEST)
    assert.equal(guestRes.statusCode, 403)
  } finally {
    // Deterministic teardown: undici keeps the connections it opened alive,
    // so drop the idle connections first, then wait for the server to stop.
    await Promise.all([panel].map(server => new Promise(resolve => {
      server.close(resolve)
      server.closeIdleConnections()
    })))
  }
})