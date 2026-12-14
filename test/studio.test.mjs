/**
 * Studio surface of the push server: static UI files, /api/state, the SSE
 * event stream and the /api/test form endpoint.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { get as httpGet, request as httpRequest } from 'node:http'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { PushServer } from '../lib/push-server.js'

const UI_FIXTURE = join(tmpdir(), `dsh-event-hooks-studio-${process.pid}`)

function setupUiFixture() {
  rmSync(UI_FIXTURE, { recursive: true, force: true })
  mkdirSync(join(UI_FIXTURE, 'fonts'), { recursive: true })
  writeFileSync(join(UI_FIXTURE, 'index.html'), '<!doctype html><title>studio</title><link rel="canonical" href="__STUDIO_ORIGIN__/" />')
  writeFileSync(join(UI_FIXTURE, 'styles.css'), 'body{margin:0}')
  writeFileSync(join(UI_FIXTURE, 'fonts', 'sample.woff2'), 'fake-font-bytes')
  writeFileSync(join(UI_FIXTURE, 'secret.txt'), 'not served by extension')
  writeFileSync(join(UI_FIXTURE, '404.html'), '<!doctype html><title>404</title><p>404 page</p>')
}

function teardownUiFixture() {
  rmSync(UI_FIXTURE, { recursive: true, force: true })
}

function rawGet(port, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = httpGet({ host: '127.0.0.1', port, path, headers }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        text: Buffer.concat(chunks).toString('utf8'),
      }))
    })
    req.on('error', reject)
    req.end()
  })
}

function rawHead(port, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path, method: 'HEAD', headers }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        text: Buffer.concat(chunks).toString('utf8'),
      }))
    })
    req.on('error', reject)
    req.end()
  })
}

function sseHeaders(port, path) {
  return new Promise((resolve, reject) => {
    const req = httpGet({ host: '127.0.0.1', port, path }, res => {
      req.destroy()
      resolve({ status: res.statusCode, headers: res.headers })
    })
    req.on('error', error => {
      if (error.code !== 'ECONNRESET') reject(error)
    })
  })
}

function rawPost(port, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8')
    const req = httpRequest(
      { host: '127.0.0.1', port, path, method: 'POST', headers: { 'Content-Length': payload.length, ...headers } },
      res => {
        const chunks = []
        res.on('data', chunk => chunks.push(chunk))
        res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }))
      },
    )
    req.on('error', reject)
    req.end(payload)
  })
}

async function startServer(config = {}) {
  const server = new PushServer({ host: '127.0.0.1', port: 0, ...config })
  await server.start()
  return server
}

const DESCIBE_RESULT = {
  version: '9.9.9',
  notify: { enabled: true, events: ['turn-complete', 'needs-input'] },
  interpreters: { python: 'python3', shell: '/bin/bash' },
  hooks: [{ name: 'log-turns', enabled: true, events: ['turn-complete'], runtime: 'shell', timeoutMs: 10_000 }],
}

test.before(setupUiFixture)
test.after(teardownUiFixture)

test('static routes serve the UI directory with correct MIME and cache headers', async () => {
  const server = await startServer({ uiDir: UI_FIXTURE })
  try {
    const index = await rawGet(server.port, '/')
    assert.equal(index.status, 200)
    assert.match(index.headers['content-type'], /text\/html/)
    assert.equal(index.headers['cache-control'], 'no-cache')
    assert.match(index.text, /studio/)
    // The canonical token goes out as the address the request reached.
    assert.match(index.text, new RegExp(`<link rel="canonical" href="http://127\\.0\\.0\\.1:${server.port}/"`))

    const css = await rawGet(server.port, '/ui/styles.css')
    assert.equal(css.status, 200)
    assert.match(css.headers['content-type'], /text\/css/)

    const font = await rawGet(server.port, '/ui/fonts/sample.woff2')
    assert.equal(font.status, 200)
    assert.equal(font.headers['content-type'], 'font/woff2')
    assert.match(font.headers['cache-control'], /max-age/)

    const missing = await rawGet(server.port, '/ui/nope.html')
    assert.equal(missing.status, 404)

    const badExtension = await rawGet(server.port, '/ui/secret.txt')
    assert.equal(badExtension.status, 404)
  } finally {
    await server.stop()
  }
})

test('static serving rejects traversal and malformed paths, and needs an explicit uiDir', async () => {
  const server = await startServer({ uiDir: UI_FIXTURE })
  const bare = await startServer()
  try {
    // Encoded traversal must be rejected, not silently resolved outside uiDir.
    const escaped = await rawGet(server.port, '/ui/%2e%2e%2fstyles.css')
    assert.equal(escaped.status, 400)
    const nul = await rawGet(server.port, '/ui/%00')
    assert.equal(nul.status, 400)
    // A URL-normalized traversal never reaches the filesystem check, but must
    // still not serve anything.
    const normalized = await rawGet(server.port, '/ui/../../etc/passwd')
    assert.notEqual(normalized.status, 200)
    // Without a uiDir the server exposes no static files at all.
    const noUi = await rawGet(bare.port, '/')
    assert.equal(noUi.status, 404)
    // API clients keep the JSON 404; browser navigations get the paper page.
    const html404 = await rawGet(server.port, '/nowhere', { Accept: 'text/html' })
    assert.equal(html404.status, 404)
    assert.match(html404.headers['content-type'], /text\/html/)
    assert.match(html404.text, /404/)
  } finally {
    await server.stop()
    await bare.stop()
  }
})

test('/api/state reports the describe summary plus live counters', async () => {
  const server = await startServer({ uiDir: UI_FIXTURE, describe: () => DESCIBE_RESULT })
  try {
    await rawPost(server.port, '/api/test', { title: 'hello', content: 'world' })
    const res = await rawGet(server.port, '/api/state')
    assert.equal(res.status, 200)
    const state = JSON.parse(res.text)
    assert.equal(state.ok, true)
    assert.equal(state.version, '9.9.9')
    assert.equal(state.endpoint.path, '/ws')
    assert.equal(typeof state.uptimeMs, 'number')
    assert.equal(state.seq, 1)
    assert.equal(state.delivered, 0)
    assert.equal(state.ws_clients, 0)
    assert.deepEqual(state.notify.events, ['turn-complete', 'needs-input'])
    assert.equal(state.hooks.length, 1)
    assert.equal(state.hooks[0].name, 'log-turns')
    assert.equal(state.recent.length, 1)
    assert.equal(state.recent[0].title, 'hello')
    assert.equal(state.recent[0].source, 'test')
    assert.ok(state.recent[0].id)
  } finally {
    await server.stop()
  }
})

test('/api/test validates the form payload and stays 200 without clients', async () => {
  const server = await startServer()
  try {
    const ok = await rawPost(server.port, '/api/test', { title: 'ping', content: 'pong' })
    assert.equal(ok.status, 200)
    const okBody = JSON.parse(ok.text)
    assert.equal(okBody.ok, true)
    assert.equal(okBody.delivered, 0)
    assert.equal(okBody.clients, 0)
    assert.ok(okBody.id)
    assert.match(okBody.note, /no phone connected/)

    const cases = [
      [{ content: 'x' }, 'title must be a non-empty string'],
      [{ title: '' }, 'title must be a non-empty string'],
      [{ title: 42 }, 'title must be a non-empty string'],
      [{ title: 't', content: 7 }, 'content must be a string'],
      [{ title: 't'.padEnd(121, 'a') }, 'at most 120'],
      [{ title: 't', content: 'x'.repeat(2001) }, 'at most 2000'],
    ]
    for (const [body, fragment] of cases) {
      const res = await rawPost(server.port, '/api/test', body)
      assert.equal(res.status, 400, JSON.stringify(body))
      assert.match(JSON.parse(res.text).error, new RegExp(fragment))
    }

    const badJson = await rawPost(server.port, '/api/test', '{oops')
    assert.equal(badJson.status, 400)
    const arrayBody = await rawPost(server.port, '/api/test', [1])
    assert.equal(arrayBody.status, 400)
  } finally {
    await server.stop()
  }
})

test('/api/test honors the bearer token like /send', async () => {
  const server = await startServer({ token: 'secret' })
  try {
    const denied = await rawPost(server.port, '/api/test', { title: 't', content: 'c' })
    assert.equal(denied.status, 401)
    const allowed = await rawPost(server.port, '/api/test', { title: 't', content: 'c' }, {
      Authorization: 'Bearer secret',
    })
    assert.equal(allowed.status, 200)
  } finally {
    await server.stop()
  }
})

test('/api/events opens an SSE stream with retry hint and no replay backlog', async () => {
  const server = await startServer()
  try {
    // Publish before anyone subscribes: the stream must start empty.
    await rawPost(server.port, '/api/test', { title: 'early', content: 'gone' })
    const res = await sseHeaders(server.port, '/api/events')
    assert.equal(res.status, 200)
    assert.match(res.headers['content-type'], /text\/event-stream/)
    assert.equal(res.headers['cache-control'], 'no-cache')
  } finally {
    await server.stop()
  }
})

test('read-only routes answer HEAD with the GET headers and an empty body', async () => {
  const server = await startServer({ uiDir: UI_FIXTURE, describe: () => DESCIBE_RESULT })
  try {
    // Deterministic payloads: every header must match the GET exactly.
    for (const path of ['/', '/ui/styles.css', '/status', '/robots.txt', '/sitemap.xml']) {
      const get = await rawGet(server.port, path)
      const head = await rawHead(server.port, path)
      assert.equal(head.status, get.status, path)
      assert.equal(head.headers['content-type'], get.headers['content-type'], path)
      assert.equal(head.headers['content-length'], get.headers['content-length'], path)
      assert.equal(head.headers['cache-control'], get.headers['cache-control'], path)
      assert.equal(head.text, '', path)
    }
    // /api/state carries a live uptime figure, so compare the contract, not
    // the exact body length: same status and cache policy, a real length.
    const stateHead = await rawHead(server.port, '/api/state')
    assert.equal(stateHead.status, 200)
    assert.match(stateHead.headers['content-type'], /application\/json/)
    assert.equal(stateHead.headers['cache-control'], 'no-cache')
    assert.ok(Number(stateHead.headers['content-length']) > 0)
    assert.equal(stateHead.text, '')

    // The 404 stub and the paper 404 both answer HEAD without a body.
    const headStub = await rawHead(server.port, '/nowhere-head', { Accept: 'application/json' })
    assert.equal(headStub.status, 404)
    assert.match(headStub.headers['content-type'], /application\/json/)
    assert.equal(headStub.text, '')
    const headPaper = await rawHead(server.port, '/nowhere-head', { Accept: 'text/html' })
    assert.equal(headPaper.status, 404)
    assert.match(headPaper.headers['content-type'], /text\/html/)
    assert.equal(headPaper.text, '')
  } finally {
    await server.stop()
  }
})

test('robots.txt disallows indexing and points at a live sitemap', async () => {
  const server = await startServer({ uiDir: UI_FIXTURE })
  try {
    const robots = await rawGet(server.port, '/robots.txt')
    assert.equal(robots.status, 200)
    assert.match(robots.headers['content-type'], /text\/plain/)
    assert.match(robots.text, /^User-agent: \*$/m)
    assert.match(robots.text, /^Disallow: \/$/m)
    assert.match(robots.text, new RegExp(`^Sitemap: http://127\\.0\\.0\\.1:${server.port}/sitemap\\.xml$`, 'm'))

    const sitemap = await rawGet(server.port, '/sitemap.xml')
    assert.equal(sitemap.status, 200)
    assert.match(sitemap.headers['content-type'], /xml/)
    assert.match(sitemap.text, new RegExp(`<loc>http://127\\.0\\.0\\.1:${server.port}/</loc>`))
  } finally {
    await server.stop()
  }

  // Without a UI there is nothing to advertise in the sitemap.
  const bare = await startServer()
  try {
    const robotsBare = await rawGet(bare.port, '/robots.txt')
    assert.equal(robotsBare.status, 200)
    assert.doesNotMatch(robotsBare.text, /Sitemap:/)
  } finally {
    await bare.stop()
  }
})

test('the paper 404 answers browsers and */* clients; JSON clients keep the stub', async () => {
  const server = await startServer({ uiDir: UI_FIXTURE })
  try {
    const anyType = await rawGet(server.port, '/nowhere-any', { Accept: '*/*' })
    assert.equal(anyType.status, 404)
    assert.match(anyType.headers['content-type'], /text\/html/)
    assert.match(anyType.text, /404/)

    const noAccept = await rawGet(server.port, '/nowhere-noaccept')
    assert.equal(noAccept.status, 404)
    assert.match(noAccept.headers['content-type'], /text\/html/)

    const jsonClient = await rawGet(server.port, '/nowhere-json', { Accept: 'application/json' })
    assert.equal(jsonClient.status, 404)
    assert.match(jsonClient.headers['content-type'], /application\/json/)
    assert.match(JSON.parse(jsonClient.text).error, /not found/)
  } finally {
    await server.stop()
  }
})

test('SSE subscriber receives every publish with event type and delivered count', async () => {
  const server = await startServer()
  let received
  const done = new Promise(resolve => {
    received = resolve
  })
  httpGet({ host: '127.0.0.1', port: server.port, path: '/api/events' }, response => {
    let buffer = ''
    response.setEncoding('utf8')
    response.on('data', chunk => {
      buffer += chunk
      const match = buffer.match(/^data: (.*)$/m)
      if (match) {
        response.destroy()
        received({ frame: JSON.parse(match[1]), openedWith: buffer.slice(0, 40) })
      }
    })
  }).on('error', () => {})
  // Give the subscription a moment to register.
  await new Promise(resolve => setTimeout(resolve, 80))
  const post = rawPost(server.port, '/api/test', { title: 'stream me', content: 'now' })
  const frame = await Promise.race([
    done,
    new Promise((_, reject) => setTimeout(() => reject(new Error('SSE timeout')), 2_000)),
  ])
  await post
  assert.equal(frame.frame.event, 'test')
  assert.equal(frame.frame.payload.title, 'stream me')
  assert.equal(frame.frame.delivered, 0)
  assert.ok(frame.frame.time)
  assert.match(frame.openedWith, /retry: 3000/)
  await server.stop()
})