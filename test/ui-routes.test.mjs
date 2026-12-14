import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import http from 'node:http'
import { createRuntime } from '../index.js'
import { createUiHandler, UI_ROUTE_PATH } from '../lib/ui-routes.js'

/**
 * Route tests without any server: fake req/res doubles plus a mock fetch for
 * the outbound user-service calls. The handler is exercised exactly the way
 * the host webServer calls it: (req, res, peer).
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

/** Mock fetch: records every call and answers from a queue or a handler. */
function mockFetch(responder) {
  const calls = []
  const impl = async (url, init) => {
    calls.push({ url, init })
    return responder(url, init, calls.length)
  }
  return { calls, impl }
}

function jsonResponse(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  }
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
  const handler = createUiHandler(runtime, { fetchImpl: mockFetch(() => jsonResponse(200, {})).impl })

  for (const peer of [undefined, null, {}, GUEST, { principal: {} }]) {
    for (const reqOptions of [
      { url: `${UI_ROUTE_PATH}/status` },
      { method: 'POST', url: `${UI_ROUTE_PATH}/test`, body: '{"hook":"ok-hook"}' },
      { method: 'POST', url: `${UI_ROUTE_PATH}/notify`, body: '{}' },
    ]) {
      const res = await call(handler, reqOptions, peer)
      assert.equal(res.statusCode, 403, `peer ${JSON.stringify(peer)} on ${reqOptions.url} must be 403`)
      assert.deepEqual(res.json(), { ok: false, error: 'forbidden' })
    }
  }
})

test('routes: GET /status returns config summary, ring buffer and service health', async () => {
  const runtime = makeRuntime()
  const { calls, impl } = mockFetch(() => jsonResponse(200, { ok: true, ws_clients: 2, seq: 7 }))
  const handler = createUiHandler(runtime, { fetchImpl: impl })

  const res = await call(handler, { url: `${UI_ROUTE_PATH}/status` })
  assert.equal(res.statusCode, 200)
  assert.equal(res.headers['Content-Type'], 'application/json; charset=utf-8')
  assert.equal(res.headers['Cache-Control'], 'no-store')

  const body = res.json()
  assert.equal(body.ok, true)
  assert.equal(body.config.enabled, true)
  assert.equal(body.config.timeoutMs, 20_000)
  assert.deepEqual(body.config.interpreters, { python: 'python3', shell: '/bin/bash' })
  assert.equal(body.config.service.url, 'http://127.0.0.1:18765')
  assert.equal(body.config.hooks.length, 3)
  const okHook = body.config.hooks.find(hook => hook.name === 'ok-hook')
  assert.deepEqual(okHook.events, ['turn-complete'])
  assert.equal(okHook.runtime, 'shell')
  assert.equal(okHook.enabled, true)
  assert.equal(okHook.scriptPreview, 'echo hello')

  assert.deepEqual(body.recent, [])
  assert.equal(body.recentVersion, 0)

  // The health probe hit the configured service URL with a short timeout.
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'http://127.0.0.1:18765/status')
  assert.ok(calls[0].init.signal instanceof AbortSignal, 'the probe must be abortable')
  assert.equal(body.service.url, 'http://127.0.0.1:18765')
  assert.equal(body.service.online, true)
  assert.equal(body.service.ws_clients, 2)
  assert.equal(typeof body.service.latencyMs, 'number')
  assert.ok(!Number.isNaN(Date.parse(body.service.checkedAt)))
})

test('routes: a dead user service is reported offline without failing the request', async () => {
  const runtime = makeRuntime()
  const handler = createUiHandler(runtime, {
    fetchImpl: async () => {
      throw new Error('ECONNREFUSED')
    },
  })
  const res = await call(handler, { url: `${UI_ROUTE_PATH}/status` })
  assert.equal(res.statusCode, 200, 'status must never fail because the service is offline')
  const body = res.json()
  assert.equal(body.service.online, false)
  assert.equal(body.service.ws_clients, null)
  assert.equal(body.service.latencyMs, null)
})

test('routes: a non-OK service response counts as offline', async () => {
  const runtime = makeRuntime()
  const handler = createUiHandler(runtime, {
    fetchImpl: async () => jsonResponse(500, { ok: false }),
  })
  const res = await call(handler, { url: `${UI_ROUTE_PATH}/status` })
  assert.equal(res.statusCode, 200)
  assert.equal(res.json().service.online, false)
})

test('routes: POST /test runs the hook, records the run and returns it', async () => {
  const runtime = makeRuntime()
  const handler = createUiHandler(runtime, { fetchImpl: mockFetch(() => jsonResponse(200, {})).impl })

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
  const handler = createUiHandler(runtime, { fetchImpl: mockFetch(() => jsonResponse(200, {})).impl })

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
  const handler = createUiHandler(runtime, { fetchImpl: mockFetch(() => jsonResponse(200, {})).impl })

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

test('routes: POST /notify delivers through the user service /send endpoint', async () => {
  const runtime = makeRuntime({ service: { url: 'http://relay.example:9000/' } })
  const { calls, impl } = mockFetch(() => jsonResponse(200, { ok: true, delivered: 1, clients: 1, id: 'n1' }))
  const handler = createUiHandler(runtime, { fetchImpl: impl })

  const res = await call(handler, {
    method: 'POST',
    url: `${UI_ROUTE_PATH}/notify`,
    body: JSON.stringify({ title: 'Hello', content: 'World' }),
  })
  assert.equal(res.statusCode, 200)
  assert.deepEqual(res.json(), { ok: true, delivered: 1, clients: 1 })

  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'http://relay.example:9000/send', 'trailing slash must be normalized')
  assert.equal(calls[0].init.method, 'POST')
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json')
  assert.deepEqual(JSON.parse(calls[0].init.body), { title: 'Hello', content: 'World' })
})

test('routes: POST /notify fills defaults and validates lengths', async () => {
  const runtime = makeRuntime()
  const { calls, impl } = mockFetch(() => jsonResponse(200, { ok: true, delivered: 0, clients: 0 }))
  const handler = createUiHandler(runtime, { fetchImpl: impl })

  const defaulted = await call(handler, {
    method: 'POST',
    url: `${UI_ROUTE_PATH}/notify`,
    body: '{}',
  })
  assert.equal(defaulted.statusCode, 200)
  const sent = JSON.parse(calls[0].init.body)
  assert.equal(typeof sent.title, 'string')
  assert.ok(sent.title.length > 0)
  assert.equal(typeof sent.content, 'string')

  const long = await call(handler, {
    method: 'POST',
    url: `${UI_ROUTE_PATH}/notify`,
    body: JSON.stringify({ title: 'x'.repeat(121), content: 'ok' }),
  })
  assert.equal(long.statusCode, 400)
  assert.match(long.json().error, /title/)

  const wrongType = await call(handler, {
    method: 'POST',
    url: `${UI_ROUTE_PATH}/notify`,
    body: JSON.stringify({ title: 42 }),
  })
  assert.equal(wrongType.statusCode, 400)
})

test('routes: an unreachable service on /notify is a 502, not a crash', async () => {
  const runtime = makeRuntime()
  const handler = createUiHandler(runtime, {
    fetchImpl: async () => {
      throw new Error('ECONNREFUSED')
    },
  })
  const res = await call(handler, {
    method: 'POST',
    url: `${UI_ROUTE_PATH}/notify`,
    body: '{}',
  })
  assert.equal(res.statusCode, 502)
  assert.equal(res.json().ok, false)
  assert.match(res.json().error, /unreachable/)
})

test('routes: method mismatch, unknown paths and oversized bodies are handled', async () => {
  const runtime = makeRuntime()
  const handler = createUiHandler(runtime, { fetchImpl: mockFetch(() => jsonResponse(200, {})).impl })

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

test('integration: real node:http round-trip with a live fake user service', async () => {
  // A stand-in for the user notification service: /status + /send.
  const received = []
  const service = http.createServer((request, response) => {
    if (request.url === '/status') {
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify({ ok: true, ws_clients: 3, seq: 9 }))
      return
    }
    if (request.method === 'POST' && request.url === '/send') {
      let body = ''
      request.on('data', chunk => { body += chunk })
      request.on('end', () => {
        received.push(JSON.parse(body))
        response.writeHead(200, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify({ ok: true, delivered: 1, clients: 1, id: 'n1' }))
      })
      return
    }
    response.writeHead(404)
    response.end()
  })
  await new Promise(resolve => service.listen(0, '127.0.0.1', resolve))

  const runtime = createRuntime({}, {
    service: { url: `http://127.0.0.1:${service.address().port}` },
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
    assert.equal(status.service.online, true)
    assert.equal(status.service.ws_clients, 3)
    assert.equal(status.config.hooks[0].name, 'echo')

    const testRes = await fetch(`${base}/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hook: 'echo' }),
    })
    assert.equal(testRes.status, 200)
    const testBody = await testRes.json()
    assert.equal(testBody.run.ok, true)
    assert.equal(testBody.run.stdoutTail, 'hi\n')
    assert.equal(runtime.recentVersion, 1)

    const notifyRes = await fetch(`${base}/notify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
    assert.equal(notifyRes.status, 200)
    const notifyBody = await notifyRes.json()
    assert.equal(notifyBody.ok, true)
    assert.equal(notifyBody.delivered, 1)
    assert.equal(received.length, 1, 'the user service must receive exactly one push')
    assert.equal(typeof received[0].title, 'string')
    assert.ok(received[0].title.length > 0)
  } finally {
    // Deterministic teardown: undici keeps the connections it opened alive, so
    // close() alone would wait for idle keep-alive sockets to time out. Drop
    // the idle connections first, then wait for both servers to actually stop.
    await Promise.all([panel, service].map(server => new Promise(resolve => {
      server.close(resolve)
      server.closeIdleConnections()
    })))
  }
})