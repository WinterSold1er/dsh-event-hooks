/**
 * Small WebSocket push hub for the ColorOS notification hook.
 *
 * The Android module (io.github.wintersold1er.coloroshook) opens
 * `ws://<host>:<port>/ws` and renders every JSON message it receives as a
 * notification. `POST /send` publishes to all connected phones, which lets
 * hooks and external scripts push through the same channel.
 *
 * Implemented on Node built-ins only: RFC 6455 handshake, frame decode, ping
 * timeout cleanup, and an HTTP control surface.
 */

import { randomUUID, createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, isAbsolute, resolve, sep } from 'node:path'

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const MAX_FRAME_BYTES = 256 * 1024
const MAX_BODY_BYTES = 256 * 1024
const PING_INTERVAL_MS = 20_000
const RECENT_LIMIT = 50
const SSE_KEEPALIVE_MS = 15_000
const TEST_TITLE_MAX = 120
const TEST_CONTENT_MAX = 2000

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
})

// Assets that never change in place get a long cache; documents and code stay
// revalidatable so a plugin update shows up on the next reload.
const LONG_CACHE_EXT = new Set(['.woff2', '.woff', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico'])

// index.html ships the canonical link with this token; it goes out as the
// address the request actually reached, so every deployment gets a correct
// canonical without a build step.
const CANONICAL_TOKEN = '__STUDIO_ORIGIN__'

function acceptKey(key) {
  return createHash('sha1').update(key + WS_GUID).digest('base64')
}

function encodeFrame(opcode, payload) {
  const length = payload.length
  let header
  if (length < 126) {
    header = Buffer.alloc(2)
    header[1] = length
  } else if (length < 65_536) {
    header = Buffer.alloc(4)
    header[1] = 126
    header.writeUInt16BE(length, 2)
  } else {
    header = Buffer.alloc(10)
    header[1] = 127
    header.writeBigUInt64BE(BigInt(length), 2)
  }
  header[0] = 0x80 | (opcode & 0x0f)
  return Buffer.concat([header, payload])
}

class Client {
  constructor(socket) {
    this.socket = socket
    this.buffer = Buffer.alloc(0)
    this.alive = true
    this.closing = false
    this.fragments = []
    this.fragmentBytes = 0
  }

  sendText(text) {
    if (this.closing || this.socket.destroyed || this.socket.writableEnded) return false
    try {
      this.socket.write(encodeFrame(0x1, Buffer.from(text, 'utf8')))
      return true
    } catch {
      this.closing = true
      return false
    }
  }

  sendClose(code = 1000) {
    if (this.closing || this.socket.destroyed || this.socket.writableEnded) return
    try {
      const payload = Buffer.alloc(2)
      payload.writeUInt16BE(code, 0)
      this.socket.write(encodeFrame(0x8, payload))
    } catch {
      // The peer is already gone; closing the socket below is enough.
    }
    this.closing = true
    this.socket.end()
  }

  close() {
    this.closing = true
    this.socket.destroy()
  }

  /** Consume buffered bytes; returns false when the connection must be dropped. */
  consume(onText) {
    for (;;) {
      if (this.buffer.length < 2) return true
      const first = this.buffer[0]
      const second = this.buffer[1]
      const fin = (first & 0x80) !== 0
      const opcode = first & 0x0f
      const masked = (second & 0x80) !== 0
      let length = second & 0x7f
      let offset = 2
      if (length === 126) {
        if (this.buffer.length < 4) return true
        length = this.buffer.readUInt16BE(2)
        offset = 4
      } else if (length === 127) {
        if (this.buffer.length < 10) return true
        const wide = this.buffer.readBigUInt64BE(2)
        if (wide > BigInt(MAX_FRAME_BYTES * 16)) return false
        length = Number(wide)
        offset = 10
      }
      if (length > MAX_FRAME_BYTES) return false
      const maskLength = masked ? 4 : 0
      if (this.buffer.length < offset + maskLength + length) return true

      let payload = this.buffer.subarray(offset + maskLength, offset + maskLength + length)
      if (masked) {
        const mask = this.buffer.subarray(offset, offset + 4)
        const unmasked = Buffer.allocUnsafe(length)
        for (let i = 0; i < length; i += 1) unmasked[i] = payload[i] ^ mask[i % 4]
        payload = unmasked
      }
      this.buffer = this.buffer.subarray(offset + maskLength + length)

      if (opcode === 0x8) {
        this.sendClose(length >= 2 ? payload.readUInt16BE(0) : 1000)
        return false
      }
      if (opcode === 0x9) {
        this.writeControl(0xa, payload.subarray(0, 125))
        continue
      }
      if (opcode === 0xa) {
        this.alive = true
        continue
      }
      if (opcode === 0x0) {
        if (this.fragments.length === 0) return false
        this.fragments.push(payload)
        this.fragmentBytes += payload.length
        if (this.fragmentBytes > MAX_FRAME_BYTES) return false
        if (!fin) continue
        const complete = Buffer.concat(this.fragments)
        this.fragments = []
        this.fragmentBytes = 0
        onText(complete.toString('utf8'))
        continue
      }
      if (opcode === 0x1 || opcode === 0x2) {
        if (!fin) {
          this.fragments = [payload]
          this.fragmentBytes = payload.length
          continue
        }
        if (opcode === 0x1) onText(payload.toString('utf8'))
        continue
      }
      return false
    }
  }

  writeControl(opcode, payload) {
    if (this.closing || this.socket.destroyed || this.socket.writableEnded) return
    try {
      this.socket.write(encodeFrame(opcode, payload))
    } catch {
      this.closing = true
    }
  }
}

export class PushServer {
  constructor({ host = '0.0.0.0', port = 18_765, path = '/ws', token = '', logger, describe, uiDir } = {}) {
    this.host = host
    this.port = port
    this.path = path
    this.token = token
    this.logger = logger
    // Optional config-summary provider for /api/state and the static Studio UI.
    // The server never reads plugin files itself; everything it exposes comes
    // from this callback (plus its own counters).
    this.describe = typeof describe === 'function' ? describe : undefined
    this.uiDir = typeof uiDir === 'string' && uiDir !== '' ? uiDir : undefined
    this.clients = new Set()
    this.seq = 0
    this.startedAt = 0
    this.deliveredTotal = 0
    this.recent = []
    this.sseClients = new Set()
    this.sseTimer = undefined
    this.server = undefined
    this.timer = undefined
    this.listening = undefined
  }

  start() {
    if (this.listening) return this.listening
    this.server = createServer((request, response) => {
      this.handleRequest(request, response).catch(error => {
        this.logger?.warn?.('event-hooks: push request failed:', error)
        if (!response.headersSent) this.sendJson(response, 500, { ok: false, error: 'internal error' })
        else response.destroy()
      })
    })
    this.server.on('upgrade', (request, socket, head) => this.handleUpgrade(request, socket, head))
    this.server.on('error', error => {
      this.logger?.error?.(`event-hooks: push server error: ${error.message}`)
    })

    this.listening = new Promise((resolve, reject) => {
      const onError = error => {
        this.server?.off('listening', onListening)
        reject(error)
      }
      const onListening = () => {
        this.server?.off('error', onError)
        const address = this.server?.address()
        if (address && typeof address === 'object') this.port = address.port
        this.startedAt = Date.now()
        this.server?.on('error', error => {
          this.logger?.error?.(`event-hooks: push server error: ${error.message}`)
        })
        this.timer = setInterval(() => this.pingClients(), PING_INTERVAL_MS)
        this.timer.unref?.()
        this.logger?.info?.(
          `event-hooks: push server listening on ws://${this.host}:${this.port}${this.path}`,
        )
        resolve(this)
      }
      this.server.once('error', onError)
      this.server.once('listening', onListening)
      this.server.listen(this.port, this.host)
    })
    return this.listening
  }

  async stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
    if (this.sseTimer) clearInterval(this.sseTimer)
    this.sseTimer = undefined
    for (const client of this.sseClients) {
      try {
        client.response.end()
      } catch {
        // The response is already gone; nothing to clean up.
      }
    }
    this.sseClients.clear()
    for (const client of this.clients) client.close()
    this.clients.clear()
    const server = this.server
    this.server = undefined
    this.listening = undefined
    if (!server) return
    await new Promise(resolve => {
      const timer = setTimeout(() => {
        server.closeAllConnections?.()
        resolve()
      }, 2_000)
      timer.unref?.()
      server.close(() => {
        clearTimeout(timer)
        resolve()
      })
      server.closeIdleConnections?.()
    })
  }

  status() {
    return { ok: true, ws_clients: this.clients.size, seq: this.seq }
  }

  /** Full state snapshot for the Studio UI (/api/state). */
  state() {
    const described = this.describe ? this.describe() ?? {} : {}
    return {
      ok: true,
      version: described.version ?? '0.0.0',
      startedAt: this.startedAt,
      uptimeMs: this.startedAt === 0 ? 0 : Date.now() - this.startedAt,
      seq: this.seq,
      delivered: this.deliveredTotal,
      ws_clients: this.clients.size,
      endpoint: { host: this.host, port: this.port, path: this.path },
      notify: described.notify ?? { events: [] },
      interpreters: described.interpreters ?? {},
      hooks: Array.isArray(described.hooks) ? described.hooks : [],
      recent: this.recent,
    }
  }

  /** Broadcast one payload; returns how many phones accepted it. */
  publish(payload) {
    const item = { ...payload }
    if (!item.id) item.id = randomUUID()
    const text = JSON.stringify(item)
    this.seq += 1

    let sent = 0
    for (const client of this.clients) {
      if (client.sendText(text)) sent += 1
      else this.drop(client)
    }
    this.deliveredTotal += sent
    this.recent.unshift({
      id: item.id,
      title: typeof item.title === 'string' ? item.title : '',
      content: typeof item.content === 'string' ? item.content : '',
      time: new Date().toISOString(),
      delivered: sent,
      source: typeof item.source === 'string' && item.source !== ''
        ? item.source
        : (typeof item.event === 'string' && item.event !== '' ? item.event : 'push'),
    })
    if (this.recent.length > RECENT_LIMIT) this.recent.length = RECENT_LIMIT
    this.emitEvent(item, sent)
    return { seq: this.seq, delivered: sent, clients: this.clients.size, payload: item }
  }

  /** Push one published item to every open Server-Sent Events stream. */
  emitEvent(item, delivered) {
    if (this.sseClients.size === 0) return
    const data = JSON.stringify({
      event: typeof item.source === 'string' && item.source !== '' ? item.source : 'push',
      payload: item,
      delivered,
      time: new Date().toISOString(),
    })
    const frame = `data: ${data}\n\n`
    for (const client of this.sseClients) {
      try {
        client.response.write(frame)
      } catch {
        this.sseClients.delete(client)
      }
    }
  }

  async handleRequest(request, response) {
    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`)
    // Read-only routes answer GET and HEAD identically; HEAD ends without a
    // body (serveStatic, sendJson and sendText honor the method).
    const method = request.method
    const readOnly = method === 'GET' || method === 'HEAD'
    if (readOnly) {
      if (url.pathname === '/') return this.serveStatic(request, response, '/index.html')
      if (url.pathname === '/ui' || url.pathname.startsWith('/ui/')) {
        return this.serveStatic(request, response, url.pathname.slice('/ui'.length) || '/')
      }
      if (url.pathname === '/robots.txt') {
        return this.sendText(response, 200, this.robotsText(request), 'text/plain; charset=utf-8', method === 'HEAD')
      }
      if (url.pathname === '/sitemap.xml') {
        return this.sendText(response, 200, this.sitemapXml(request), 'application/xml; charset=utf-8', method === 'HEAD')
      }
      if (url.pathname === '/api/state') {
        this.sendJson(response, 200, this.state(), {}, method === 'HEAD')
        return
      }
      if (method === 'GET' && url.pathname === '/api/events') return this.handleSse(request, response)
    }
    if (request.method === 'POST' && url.pathname === '/api/test') {
      if (!this.authorized(request, response)) return
      const body = await readBody(request, MAX_BODY_BYTES)
      if (body === undefined) {
        this.sendJson(response, 413, { ok: false, error: 'body too large' })
        return
      }
      let payload
      try {
        payload = JSON.parse(body.toString('utf8'))
      } catch (error) {
        this.sendJson(response, 400, { ok: false, error: `invalid JSON: ${error.message}` })
        return
      }
      if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
        this.sendJson(response, 400, { ok: false, error: 'JSON body must be an object' })
        return
      }
      const { title, content } = payload
      if (typeof title !== 'string' || title.trim() === '') {
        this.sendJson(response, 400, { ok: false, error: 'title must be a non-empty string' })
        return
      }
      if (title.length > TEST_TITLE_MAX) {
        this.sendJson(response, 400, { ok: false, error: `title must be at most ${TEST_TITLE_MAX} characters` })
        return
      }
      if (typeof content !== 'string') {
        this.sendJson(response, 400, { ok: false, error: 'content must be a string' })
        return
      }
      if (content.length > TEST_CONTENT_MAX) {
        this.sendJson(response, 400, { ok: false, error: `content must be at most ${TEST_CONTENT_MAX} characters` })
        return
      }
      const result = this.publish({ title: title.trim(), content, source: 'test' })
      this.sendJson(response, 200, {
        ok: true,
        delivered: result.delivered,
        clients: result.clients,
        id: result.payload.id,
        ...(result.delivered === 0 ? { note: 'no phone connected; the push was published but delivered to nobody' } : {}),
      })
      return
    }
    if (request.method === 'POST' && url.pathname === '/send') {
      if (!this.authorized(request, response)) return
      const body = await readBody(request, MAX_BODY_BYTES)
      if (body === undefined) {
        this.sendJson(response, 413, { ok: false, error: 'body too large' })
        return
      }
      let payload
      try {
        payload = body.length === 0 ? { title: 'DSH', content: 'empty push' } : JSON.parse(body.toString('utf8'))
      } catch (error) {
        this.sendJson(response, 400, { ok: false, error: `invalid JSON: ${error.message}` })
        return
      }
      if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
        this.sendJson(response, 400, { ok: false, error: 'JSON body must be an object' })
        return
      }
      this.sendJson(response, 200, { ok: true, ...this.publish(payload) })
      return
    }
    if (readOnly && (url.pathname === '/status' || url.pathname === '/health')) {
      if (!this.authorized(request, response)) return
      this.sendJson(response, 200, this.status(), {}, method === 'HEAD')
      return
    }
    // A browser navigation that lands nowhere gets the paper 404 page; API
    // clients (and anything that explicitly asks for JSON) keep the stub.
    // `*/*` and a missing Accept read as a plain browser/curl navigation.
    const accept = String(request.headers.accept ?? '')
    const wantsHtml = accept === '' || accept.includes('text/html') || accept.includes('*/*')
    if (readOnly && this.uiDir && wantsHtml) {
      const served = await this.serveStatic(request, response, '/404.html', 404)
      if (served) return
    }
    this.sendJson(response, 404, { ok: false, error: 'not found' }, {}, method === 'HEAD')
  }

  /**
   * Serve one file from the Studio UI directory. The request path is resolved
   * strictly inside uiDir: anything that escapes it (traversal, encoded
   * traversal, NUL bytes) is a 400, a missing file is a 404. Returns true when
   * a response was written.
   */
  async serveStatic(request, response, subPath, status = 200) {
    const notFound = () => {
      if (status !== 200) return false
      this.sendJson(response, 404, { ok: false, error: 'not found' })
      return true
    }
    if (!this.uiDir) {
      return notFound()
    }
    let decoded
    try {
      decoded = decodeURIComponent(subPath)
    } catch {
      this.sendJson(response, 400, { ok: false, error: 'malformed path' })
      return true
    }
    if (decoded.includes('\0')) {
      this.sendJson(response, 400, { ok: false, error: 'malformed path' })
      return true
    }
    const root = resolve(this.uiDir)
    const target = isAbsolute(decoded)
      ? resolve(root, decoded.slice(1))
      : resolve(root, `.${decoded.startsWith('/') ? '' : '/'}${decoded}`)
    if (target !== root && !target.startsWith(root + sep)) {
      this.sendJson(response, 400, { ok: false, error: 'path escapes the UI directory' })
      return true
    }
    const ext = extname(target).toLowerCase()
    const type = MIME_TYPES[ext]
    if (type === undefined) {
      return notFound()
    }
    let data
    try {
      data = await readFile(target)
    } catch {
      return notFound()
    }
    if (ext === '.html') {
      const text = data.toString('utf8')
      if (text.includes(CANONICAL_TOKEN)) {
        data = Buffer.from(text.replaceAll(CANONICAL_TOKEN, this.originOf(request)), 'utf8')
      }
    }
    response.writeHead(status, {
      'Content-Type': type,
      'Content-Length': data.length,
      'Cache-Control': LONG_CACHE_EXT.has(ext) ? 'public, max-age=86400' : 'no-cache',
    })
    response.end(request.method === 'HEAD' ? undefined : data)
    return true
  }

  /** Open a Server-Sent Events stream; one `data:` frame per publish. */
  handleSse(request, response) {
    void request
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    response.write('retry: 3000\n\n')
    const client = { response }
    this.sseClients.add(client)
    response.on('close', () => this.sseClients.delete(client))
    if (!this.sseTimer) {
      this.sseTimer = setInterval(() => {
        for (const sse of this.sseClients) {
          try {
            sse.response.write(': keepalive\n\n')
          } catch {
            this.sseClients.delete(sse)
          }
        }
      }, SSE_KEEPALIVE_MS)
      this.sseTimer.unref?.()
    }
  }

  authorized(request, response) {
    if (!this.token) return true
    if (request.headers.authorization === `Bearer ${this.token}`) return true
    this.sendJson(response, 401, { ok: false, error: 'unauthorized' }, { 'WWW-Authenticate': 'Bearer' })
    return false
  }

  sendJson(response, status, data, extraHeaders = {}, headOnly = false) {
    const body = Buffer.from(JSON.stringify(data), 'utf8')
    response.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': body.length,
      'Cache-Control': 'no-cache',
      ...extraHeaders,
    })
    response.end(headOnly ? undefined : body)
  }

  /** Plain-text response (robots.txt and friends); HEAD keeps the headers. */
  sendText(response, status, text, type, headOnly = false) {
    const body = Buffer.from(text, 'utf8')
    response.writeHead(status, {
      'Content-Type': type,
      'Content-Length': body.length,
      'Cache-Control': 'no-cache',
    })
    response.end(headOnly ? undefined : body)
  }

  /** The address this server is reachable on, taken from the request itself. */
  originOf(request) {
    return `http://${request.headers.host ?? `${this.host}:${this.port}`}`
  }

  robotsText(request) {
    const lines = ['User-agent: *', 'Disallow: /', '']
    if (this.uiDir) lines.push(`Sitemap: ${this.originOf(request)}/sitemap.xml`)
    return `${lines.join('\n')}\n`
  }

  sitemapXml(request) {
    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      '  <url>',
      `    <loc>${this.originOf(request)}/</loc>`,
      '  </url>',
      '</urlset>',
      '',
    ].join('\n')
  }

  handleUpgrade(request, socket, head) {
    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`)
    const key = request.headers['sec-websocket-key']
    const upgrade = String(request.headers.upgrade ?? '').toLowerCase()
    if (url.pathname !== this.path || upgrade !== 'websocket' || !key) {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')
      return
    }
    if (this.token && request.headers.authorization !== `Bearer ${this.token}`) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n')
      return
    }

    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n'
      + 'Upgrade: websocket\r\n'
      + 'Connection: Upgrade\r\n'
      + `Sec-WebSocket-Accept: ${acceptKey(String(key))}\r\n\r\n`,
    )

    const client = new Client(socket)
    this.clients.add(client)
    this.logger?.info?.(`event-hooks: phone connected (${this.clients.size} client(s))`)

    if (head && head.length > 0) {
      client.buffer = Buffer.concat([client.buffer, head])
      if (!client.consume(text => this.onClientText(client, text))) this.drop(client)
    }
    if (client.closing) return

    socket.on('data', chunk => {
      client.alive = true
      client.buffer = Buffer.concat([client.buffer, chunk])
      if (client.buffer.length > MAX_FRAME_BYTES * 2) {
        this.drop(client)
        return
      }
      if (!client.consume(text => this.onClientText(client, text))) this.drop(client)
    })
    const drop = () => this.drop(client)
    socket.on('error', drop)
    // An abrupt peer (RST / half-close) can surface as 'end' without ever
    // firing 'close', which would otherwise leave the client registered
    // until the ping timeout sweep.
    socket.on('end', drop)
    socket.on('close', drop)
  }

  onClientText(client, text) {
    // The Android module only receives; treat any inbound text as a liveness
    // signal and never let it inject state.
    client.alive = true
    void text
  }

  drop(client) {
    if (!this.clients.delete(client)) return
    client.close()
    this.logger?.info?.(`event-hooks: phone disconnected (${this.clients.size} client(s))`)
  }

  pingClients() {
    for (const client of this.clients) {
      if (!client.alive) {
        this.drop(client)
        continue
      }
      client.alive = false
      client.writeControl(0x9, Buffer.from('keepalive'))
    }
  }
}

function readBody(request, limit) {
  return new Promise(resolve => {
    const chunks = []
    let total = 0
    let done = false
    request.on('data', chunk => {
      if (done) return
      total += chunk.length
      if (total > limit) {
        done = true
        resolve(undefined)
        request.resume()
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => {
      if (done) return
      done = true
      resolve(Buffer.concat(chunks))
    })
    request.on('error', () => {
      if (done) return
      done = true
      resolve(undefined)
    })
  })
}
