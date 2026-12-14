/**
 * Owner-only JSON routes backing the in-DSH Event hooks panel.
 *
 * The routes live under `/plugin/event-hooks` and are registered on the host
 * `webServer` with `auth: 'required'`; every handler still re-checks that the
 * calling peer is the host owner (`peer.principal.kind === 'owner'`) and
 * answers everyone else with 403. The browser client calls them same-origin
 * with its session cookie, so no token ever leaves the machine.
 *
 * Endpoints (relative to the prefix):
 *   GET  /status  config summary + recent-run ring buffer + user-service health
 *   POST /test    run one configured hook against a sample payload
 *   POST /notify  deliver one test notification through the user's service
 *
 * Nothing here pushes to a phone on its own: `/notify` only calls the
 * user-side notification service configured as `service.url` (for example a
 * standalone event-hooks-studio relay), exactly like a shell hook would.
 */

/** Route prefix registered on the host web server. */
export const UI_ROUTE_PATH = '/plugin/event-hooks'

/** Request bodies are capped; the panel never sends anything close to this. */
const MAX_BODY_BYTES = 16 * 1024

/** Health-check budget for the user service (fast fail, the panel retries). */
const SERVICE_TIMEOUT_MS = 800

/** Budget for the "send test notification" call. */
const NOTIFY_TIMEOUT_MS = 3_000

const NOTIFY_TITLE_LIMIT = 120
const NOTIFY_CONTENT_LIMIT = 4_000

/** Script preview shown in the panel: first lines, newline-preserving, clipped. */
const PREVIEW_LINES = 8
const PREVIEW_CHARS = 480

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

/** Read a request body, rejecting (with `tooLarge`) once the cap is passed. */
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false
    const finish = (error, value) => {
      if (settled) return
      settled = true
      if (error) reject(error)
      else resolve(value)
    }
    req.on('data', chunk => {
      size += chunk.length
      if (size > limit) {
        const error = new Error('body too large')
        error.tooLarge = true
        finish(error)
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => finish(null, Buffer.concat(chunks)))
    req.on('error', finish)
  })
}

async function readJsonBody(req) {
  let raw
  try {
    raw = await readBody(req, MAX_BODY_BYTES)
  } catch (error) {
    if (error && error.tooLarge) {
      const oversized = new Error('body too large')
      oversized.status = 413
      throw oversized
    }
    throw error
  }
  if (raw.length === 0) return {}
  let parsed
  try {
    parsed = JSON.parse(raw.toString('utf8'))
  } catch {
    const invalid = new Error('invalid JSON body')
    invalid.status = 400
    throw invalid
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    const invalid = new Error('JSON body must be an object')
    invalid.status = 400
    throw invalid
  }
  return parsed
}

function trimTrailingSlash(url) {
  return url.endsWith('/') ? url.slice(0, -1) : url
}

/** One line of the config summary the panel renders; no full script bodies. */
function scriptPreview(hook) {
  if (hook.file) {
    const args = hook.args.length === 0 ? '' : ` ${hook.args.join(' ')}`
    return `file: ${hook.file}${args}`
  }
  const preview = hook.script.split('\n').slice(0, PREVIEW_LINES).join('\n')
  return preview.length > PREVIEW_CHARS ? `${preview.slice(0, PREVIEW_CHARS)}\n…` : preview
}

function configSummary(config) {
  return {
    enabled: config.enabled,
    timeoutMs: config.timeoutMs,
    interpreters: config.interpreters,
    service: { url: config.service.url },
    hooks: config.hooks.map(hook => ({
      name: hook.name,
      events: hook.events,
      runtime: hook.runtime,
      enabled: hook.enabled,
      timeoutMs: hook.timeoutMs,
      scriptPreview: scriptPreview(hook),
    })),
  }
}

/**
 * Probe the user-side notification service. Never throws: a dead service is
 * reported as `online: false` so the panel keeps rendering.
 */
async function serviceHealth(config, fetchImpl) {
  const url = config.service.url
  const checkedAt = new Date().toISOString()
  const startedAt = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), SERVICE_TIMEOUT_MS)
  try {
    const response = await fetchImpl(`${trimTrailingSlash(url)}/status`, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: controller.signal,
    })
    const latencyMs = Date.now() - startedAt
    if (!response || response.ok !== true) {
      return { url, online: false, ws_clients: null, latencyMs: null, checkedAt }
    }
    let data = null
    try {
      data = await response.json()
    } catch {
      data = null
    }
    const clients = data && typeof data.ws_clients === 'number' ? data.ws_clients : null
    return { url, online: true, ws_clients: clients, latencyMs, checkedAt }
  } catch {
    return { url, online: false, ws_clients: null, latencyMs: null, checkedAt }
  } finally {
    // The panel polls /status on a timer, so an uncleared abort timer would
    // pile up one pending 800 ms timer per probe. Clear it like /notify does.
    clearTimeout(timer)
  }
}

/** POST /notify body validation; defaults match the panel's test button. */
function normalizeNotifyBody(body) {
  const title = body.title === undefined ? 'DSH test notification' : body.title
  const content = body.content === undefined
    ? 'Sent from the DSH Event hooks panel.'
    : body.content
  if (typeof title !== 'string' || title.trim() === '') {
    const invalid = new Error('title must be a non-empty string')
    invalid.status = 400
    throw invalid
  }
  if (typeof content !== 'string' || content.trim() === '') {
    const invalid = new Error('content must be a non-empty string')
    invalid.status = 400
    throw invalid
  }
  if (title.length > NOTIFY_TITLE_LIMIT) {
    const invalid = new Error(`title must be at most ${NOTIFY_TITLE_LIMIT} characters`)
    invalid.status = 400
    throw invalid
  }
  if (content.length > NOTIFY_CONTENT_LIMIT) {
    const invalid = new Error(`content must be at most ${NOTIFY_CONTENT_LIMIT} characters`)
    invalid.status = 400
    throw invalid
  }
  return { title: title.trim(), content: content.trim() }
}

/**
 * Build the route handler for one runtime.
 *
 * @param {ReturnType<import('../index.js').createRuntime>} runtime
 * @param {{ fetchImpl?: typeof fetch }} [options] test seam for the outbound
 *   user-service calls; defaults to the global fetch.
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, peer?: unknown) => Promise<void>}
 */
export function createUiHandler(runtime, options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch

  return async function handler(req, res, peer) {
    try {
      if (peer?.principal?.kind !== 'owner') {
        sendJson(res, 403, { ok: false, error: 'forbidden' })
        return
      }

      let pathname
      try {
        pathname = new URL(req.url, 'http://event-hooks.local').pathname
      } catch {
        sendJson(res, 400, { ok: false, error: 'invalid request URL' })
        return
      }

      if (!pathname.startsWith(UI_ROUTE_PATH)) {
        sendJson(res, 404, { ok: false, error: 'not found' })
        return
      }
      const sub = pathname.slice(UI_ROUTE_PATH.length) || '/'

      if (sub === '/' || sub === '/status') {
        if (req.method !== 'GET') {
          sendJson(res, 405, { ok: false, error: 'method not allowed' })
          return
        }
        const config = runtime.config
        const service = await serviceHealth(config, fetchImpl)
        sendJson(res, 200, {
          ok: true,
          config: configSummary(config),
          recent: runtime.recent(),
          recentVersion: runtime.recentVersion,
          service,
        })
        return
      }

      if (sub === '/test') {
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'method not allowed' })
          return
        }
        const body = await readJsonBody(req)
        const name = body.hook
        if (typeof name !== 'string' || name.trim() === '') {
          sendJson(res, 400, { ok: false, error: 'hook must be a non-empty string' })
          return
        }
        const entry = await runtime.testRun(name.trim())
        if (entry === null) {
          sendJson(res, 404, { ok: false, error: 'unknown hook' })
          return
        }
        sendJson(res, 200, { ok: true, run: entry })
        return
      }

      if (sub === '/notify') {
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'method not allowed' })
          return
        }
        const body = await readJsonBody(req)
        let payload
        try {
          payload = normalizeNotifyBody(body)
        } catch (error) {
          sendJson(res, error.status ?? 400, { ok: false, error: error.message })
          return
        }
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), NOTIFY_TIMEOUT_MS)
        try {
          const response = await fetchImpl(`${trimTrailingSlash(runtime.config.service.url)}/send`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: controller.signal,
          })
          if (!response || response.ok !== true) {
            const status = response && typeof response.status === 'number' ? response.status : 0
            sendJson(res, 502, { ok: false, error: `notification service responded ${status}` })
            return
          }
          let data = null
          try {
            data = await response.json()
          } catch {
            data = null
          }
          sendJson(res, 200, {
            ok: true,
            delivered: data && typeof data.delivered === 'number' ? data.delivered : null,
            clients: data && typeof data.clients === 'number' ? data.clients : null,
          })
        } catch {
          sendJson(res, 502, { ok: false, error: 'notification service unreachable' })
        } finally {
          clearTimeout(timer)
        }
        return
      }

      sendJson(res, 404, { ok: false, error: 'not found' })
    } catch (error) {
      if (error && typeof error.status === 'number') {
        sendJson(res, error.status, { ok: false, error: error.message })
        return
      }
      // Unexpected failures stay generic: the panel is owner-only, but the
      // response should not leak internals either.
      sendJson(res, 500, { ok: false, error: 'internal error' })
    }
  }
}