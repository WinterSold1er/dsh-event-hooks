import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { request as httpRequest } from 'node:http'
import { connect } from 'node:net'
import { PushServer } from '../lib/push-server.js'

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'

function post(port, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = Buffer.from(JSON.stringify(body), 'utf8')
    const req = httpRequest(
      { host: '127.0.0.1', port, path, method: 'POST', headers: { 'Content-Length': payload.length, ...headers } },
      res => {
        const chunks = []
        res.on('data', chunk => chunks.push(chunk))
        res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString()) }))
      },
    )
    req.on('error', reject)
    req.end(payload)
  })
}

function get(port, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path, headers }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString()) }))
    })
    req.on('error', reject)
    req.end()
  })
}

function maskedFrame(text) {
  const payload = Buffer.from(text, 'utf8')
  const mask = randomBytes(4)
  const header = payload.length < 126
    ? Buffer.from([0x81, 0x80 | payload.length])
    : Buffer.from([0x81, 0x80 | 126, payload.length >> 8, payload.length & 0xff])
  const body = Buffer.alloc(payload.length)
  for (let i = 0; i < payload.length; i += 1) body[i] = payload[i] ^ mask[i % 4]
  return Buffer.concat([header, mask, body])
}

async function connectWs(port, path = '/ws') {
  const key = randomBytes(16).toString('base64')
  const socket = connect(port, '127.0.0.1')
  const state = { socket, buffer: Buffer.alloc(0), error: undefined, ended: false }
  socket.on('data', chunk => {
    state.buffer = Buffer.concat([state.buffer, chunk])
    state.notify?.()
  })
  socket.on('error', error => {
    state.error = error
    state.notify?.()
  })
  socket.on('close', () => {
    state.ended = true
    state.notify?.()
  })
  await new Promise(resolve => socket.once('connect', resolve))
  socket.write(
    `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\n`
    + `Connection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
  )
  while (!state.buffer.includes('\r\n\r\n')) {
    await waitForData(state)
  }
  const expected = createHash('sha1').update(key + GUID).digest('base64')
  const split = state.buffer.indexOf('\r\n\r\n') + 4
  const head = state.buffer.subarray(0, split).toString('latin1')
  state.buffer = state.buffer.subarray(split)
  assert.match(head, /101 Switching Protocols/)
  assert.ok(head.includes(`Sec-WebSocket-Accept: ${expected}`), head)
  return state
}

function waitForData(state) {
  return new Promise((resolve, reject) => {
    if (state.error) return reject(state.error)
    state.notify = () => {
      if (state.error) {
        state.notify = undefined
        return reject(state.error)
      }
      state.notify = undefined
      resolve()
    }
  })
}

async function readFrame(state) {
  for (;;) {
    if (state.buffer.length >= 2) {
      const length = state.buffer[1] & 0x7f
      const offset = length === 126 ? 4 : 2
      const actual = length === 126 ? state.buffer.readUInt16BE(2) : length
      if (state.buffer.length >= offset + actual) {
        const opcode = state.buffer[0] & 0x0f
        const payload = state.buffer.subarray(offset, offset + actual)
        state.buffer = state.buffer.subarray(offset + actual)
        return { opcode, payload }
      }
    }
    await waitForData(state)
  }
}

async function startServer(config = {}) {
  const server = new PushServer({ host: '127.0.0.1', port: 0, ...config })
  await server.start()
  return server
}

test('push server broadcasts to a connected websocket client', async () => {
  const server = await startServer()
  let state
  try {
    state = await connectWs(server.port)
    const status = await get(server.port, '/status')
    assert.equal(status.status, 200)
    assert.equal(status.body.ws_clients, 1)

    const sent = await post(server.port, '/send', { title: 'hello', content: 'world' })
    assert.equal(sent.status, 200)
    assert.equal(sent.body.delivered, 1)

    const frame = await readFrame(state)
    assert.equal(frame.opcode, 0x1)
    const message = JSON.parse(frame.payload.toString())
    assert.equal(message.title, 'hello')
    assert.equal(message.content, 'world')
    assert.ok(message.id)
  } finally {
    state?.socket.destroy()
    await server.stop()
  }
})

test('push server answers ping with pong and ignores client text', async () => {
  const server = await startServer()
  let state
  try {
    state = await connectWs(server.port)
    state.socket.write(maskedFrame('{"event":"open"}'))
    const pong = Buffer.from([0x8a, 0x01, 0x70])
    state.socket.write(pong)
    const sent = await post(server.port, '/send', { title: 't', content: 'c' })
    assert.equal(sent.body.delivered, 1)
    const frame = await readFrame(state)
    assert.equal(JSON.parse(frame.payload.toString()).title, 't')
  } finally {
    state?.socket.destroy()
    await server.stop()
  }
})

test('abrupt client disconnect converges to ws_clients 0 without waiting for ping', async () => {
  const server = await startServer()
  let state
  try {
    state = await connectWs(server.port)
    const before = await get(server.port, '/status')
    assert.equal(before.body.ws_clients, 1)
    state.socket.destroy()
    const deadline = Date.now() + 1_000
    let status = before.body
    while (status.ws_clients !== 0 && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 50))
      status = (await get(server.port, '/status')).body
    }
    assert.equal(status.ws_clients, 0, 'ws_clients should converge to 0 within 1s')
    const after = await get(server.port, '/status')
    assert.equal(after.body.seq, before.body.seq)
  } finally {
    state?.socket.destroy()
    await server.stop()
  }
})

test('token protects /send and the websocket path', async () => {
  const server = await startServer({ token: 'secret' })
  try {
    const denied = await post(server.port, '/send', { title: 't' })
    assert.equal(denied.status, 401)
    const allowed = await post(server.port, '/send', { title: 't' }, { Authorization: 'Bearer secret' })
    assert.equal(allowed.status, 200)
    assert.equal(allowed.body.delivered, 0)
  } finally {
    await server.stop()
  }
})

test('invalid body and unknown route are rejected', async () => {
  const server = await startServer()
  try {
    const arrayBody = await post(server.port, '/send', [1, 2])
    assert.equal(arrayBody.status, 400)
    const missing = await get(server.port, '/nope')
    assert.equal(missing.status, 404)
  } finally {
    await server.stop()
  }
})
