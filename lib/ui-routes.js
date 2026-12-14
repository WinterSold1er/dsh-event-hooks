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
 *   GET  /status  config summary + recent-run ring buffer
 *   POST /test    run one configured hook against a sample payload
 *
 * The routes only read the runtime's in-memory state and run a configured
 * hook; nothing is sent anywhere else.
 */

/** Route prefix registered on the host web server. */
export const UI_ROUTE_PATH = '/plugin/event-hooks'

/** Request bodies are capped; the panel never sends anything close to this. */
const MAX_BODY_BYTES = 16 * 1024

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
 * Build the route handler.
 *
 * @param {ReturnType<import('../index.js').createRuntime>} runtime
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, peer?: unknown) => Promise<void>}
 */
export function createUiHandler(runtime) {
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
        sendJson(res, 200, {
          ok: true,
          config: configSummary(runtime.config),
          recent: runtime.recent(),
          recentVersion: runtime.recentVersion,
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