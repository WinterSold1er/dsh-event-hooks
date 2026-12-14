/**
 * Configuration normalization for the event-hooks plugin.
 *
 * The loader validates `Config` before `apply()` runs, so this module only
 * fills safe defaults and turns invalid values into loud startup errors instead
 * of silent no-ops.
 */

export const EVENT_NAMES = [
  'turn-complete',
  'turn-error',
  'turn-aborted',
  'turn-max-tokens',
  'turn-blocked',
  'needs-input',
  'needs-approval',
]

export const RUNTIMES = ['python', 'shell']

const DEFAULT_INTERPRETERS = Object.freeze({
  python: 'python3',
  shell: '/bin/bash',
})

const DEFAULT_EVENTS = Object.freeze(['turn-complete', 'needs-input', 'needs-approval'])

function fail(message) {
  throw new Error(`event-hooks: ${message}`)
}

function asRecord(value, label) {
  if (value === undefined || value === null) return {}
  if (typeof value !== 'object' || Array.isArray(value)) fail(`${label} must be an object`)
  return value
}

function asString(value, label, fallback) {
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'string') fail(`${label} must be a string`)
  return value
}

function asStringMap(value, label) {
  const record = asRecord(value, label)
  const result = {}
  for (const [key, entry] of Object.entries(record)) {
    if (typeof entry === 'string') result[key] = entry
    else if (typeof entry === 'number' || typeof entry === 'boolean') result[key] = String(entry)
    else fail(`${label}.${key} must be a string`)
  }
  return result
}

function asTimeout(value, label, fallback) {
  if (value === undefined || value === null) return fallback
  if (!Number.isFinite(value) || value <= 0) fail(`${label} must be a positive number of milliseconds`)
  return Math.floor(value)
}

function asEventList(value, label, fallback) {
  if (value === undefined || value === null) return [...fallback]
  if (!Array.isArray(value)) fail(`${label} must be an array of event names`)
  if (value.length === 0) return []
  const names = []
  for (const entry of value) {
    if (typeof entry !== 'string' || !EVENT_NAMES.includes(entry)) {
      fail(`${label} contains unknown event ${JSON.stringify(entry)}; expected one of ${EVENT_NAMES.join(', ')}`)
    }
    if (!names.includes(entry)) names.push(entry)
  }
  return names
}

function normalizeHook(raw, index, defaults) {
  const label = `hooks[${index}]`
  const hook = asRecord(raw, label)
  const name = asString(hook.name, `${label}.name`, '')
  if (name.trim() === '') fail(`${label}.name must be a non-empty string`)

  const runtime = asString(hook.runtime, `${label}.runtime`, 'shell')
  if (!RUNTIMES.includes(runtime)) {
    fail(`${label}.runtime must be one of ${RUNTIMES.join(', ')}`)
  }

  const script = asString(hook.script, `${label}.script`, '')
  const file = asString(hook.file, `${label}.file`, '')
  if (script.trim() !== '' && file.trim() !== '') {
    fail(`${label} sets both script and file; choose one`)
  }
  if (script.trim() === '' && file.trim() === '') {
    fail(`${label} needs a script or a file`)
  }

  const args = hook.args === undefined || hook.args === null ? [] : hook.args
  if (!Array.isArray(args) || args.some(arg => typeof arg !== 'string')) {
    fail(`${label}.args must be an array of strings`)
  }

  return {
    name,
    enabled: hook.enabled === undefined || hook.enabled === null ? true : Boolean(hook.enabled),
    events: asEventList(hook.events, `${label}.events`, ['turn-complete']),
    runtime,
    script,
    file,
    args: [...args],
    env: asStringMap(hook.env, `${label}.env`),
    cwd: asString(hook.cwd, `${label}.cwd`, ''),
    timeoutMs: asTimeout(hook.timeoutMs, `${label}.timeoutMs`, 0) || defaults.timeoutMs,
  }
}

/**
 * @param {unknown} raw
 * @returns {{
 *   enabled: boolean,
 *   interpreters: { python: string, shell: string },
 *   environment: Record<string, string>,
 *   cwd: string,
 *   timeoutMs: number,
 *   includeSubagents: boolean,
 *   push: { enabled: boolean, host: string, port: number, path: string, token: string },
 *   notify: { enabled: boolean, events: string[] },
 *   hooks: Array<Record<string, unknown>>,
 * }}
 */
export function normalizeConfig(raw) {
  const source = asRecord(raw, 'config')

  const interpretersRaw = asRecord(source.interpreters, 'interpreters')
  const interpreters = {
    python: asString(interpretersRaw.python, 'interpreters.python', DEFAULT_INTERPRETERS.python).trim(),
    shell: asString(interpretersRaw.shell, 'interpreters.shell', DEFAULT_INTERPRETERS.shell).trim(),
  }
  for (const [name, value] of Object.entries(interpreters)) {
    if (value === '') fail(`interpreters.${name} must be a non-empty command or path`)
  }

  const timeoutMs = asTimeout(source.timeoutMs, 'timeoutMs', 20_000)

  const pushRaw = asRecord(source.push, 'push')
  const host = asString(pushRaw.host, 'push.host', '0.0.0.0').trim()
  if (host === '') fail('push.host must be a non-empty bind address')
  const port = pushRaw.port === undefined || pushRaw.port === null ? 18_765 : pushRaw.port
  if (!Number.isInteger(port) || port < 0 || port > 65_535) fail('push.port must be an integer between 0 and 65535')
  const path = asString(pushRaw.path, 'push.path', '/ws').trim()
  if (!path.startsWith('/')) fail('push.path must start with "/"')
  const token = asString(pushRaw.token, 'push.token', '')

  const notifyRaw = asRecord(source.notify, 'notify')

  const hooksRaw = source.hooks === undefined || source.hooks === null ? [] : source.hooks
  if (!Array.isArray(hooksRaw)) fail('hooks must be an array')

  return {
    enabled: source.enabled === undefined || source.enabled === null ? true : Boolean(source.enabled),
    interpreters,
    environment: asStringMap(source.environment, 'environment'),
    cwd: asString(source.cwd, 'cwd', ''),
    timeoutMs,
    includeSubagents: Boolean(source.includeSubagents),
    push: {
      enabled: pushRaw.enabled === undefined || pushRaw.enabled === null ? true : Boolean(pushRaw.enabled),
      host,
      port,
      path,
      token,
    },
    notify: {
      enabled: notifyRaw.enabled === undefined || notifyRaw.enabled === null ? true : Boolean(notifyRaw.enabled),
      events: asEventList(notifyRaw.events, 'notify.events', DEFAULT_EVENTS),
    },
    hooks: hooksRaw.map((hook, index) => normalizeHook(hook, index, { timeoutMs })),
  }
}
