/**
 * dsh-event-hooks — run Python or shell code when DSH events happen.
 *
 * Events:
 *   turn-complete     a turn ended cleanly
 *   turn-error        a turn ended with an error
 *   turn-aborted      a turn was cancelled (payload carries cancelKind)
 *   turn-max-tokens   a step hit its output-token ceiling
 *   turn-blocked      a turn was blocked
 *   needs-input       your agent asked a structured question (ask_user_question)
 *   needs-approval    an approval prompt is waiting for you
 *
 * Every event can run any number of configured scripts (payload on stdin plus
 * DSH_* environment variables), and the built-in push channel forwards a
 * notification to the phone through the ColorOS notification hook.
 */

import { readFileSync } from 'node:fs'
import { isAbsolute, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizeConfig } from './lib/config.js'
import { runHook } from './lib/executor.js'
import { PushServer } from './lib/push-server.js'
import { clip } from './lib/text.js'

const PLUGIN_DIR = dirname(fileURLToPath(import.meta.url))
const PKG = JSON.parse(readFileSync(join(PLUGIN_DIR, 'package.json'), 'utf8'))

export const name = 'event-hooks'
export const version = PKG.version

/**
 * Config uses the Standard Schema interface instead of a schema library: the
 * plugin wants zero runtime dependencies and therefore does not use
 * schemastery. Cordis validates this config at load time via the Standard
 * Schema interface (V1 is supported since cordis 4.x), so runtime validation
 * and defaults work normally.
 *
 * Consequence: the Settings UI only renders native Schemastery forms, so
 * `cordis_inspect`'s Config catalog reports this plugin as `unsupported` and
 * no form is generated. Configure via `cordis.patch.yml`; see docs/DETAIL.md.
 */
export const Config = {
  '~standard': {
    version: 1,
    vendor: 'dsh-event-hooks',
    validate(value) {
      try {
        return { value: normalizeConfig(value) }
      } catch (error) {
        return { issues: [{ message: error instanceof Error ? error.message : String(error) }] }
      }
    },
  },
}

const TITLES = {
  'turn-complete': 'DSH 会话完成',
  'turn-error': 'DSH 会话出错',
  'turn-aborted': 'DSH 会话已中止',
  'turn-max-tokens': 'DSH 会话触及输出上限',
  'turn-blocked': 'DSH 会话被阻塞',
  'needs-input': 'DSH 等待你的选择',
  'needs-approval': 'DSH 请求授权',
}

const END_REASON_EVENTS = {
  completed: 'turn-complete',
  error: 'turn-error',
  aborted: 'turn-aborted',
  'max-tokens': 'turn-max-tokens',
  blocked: 'turn-blocked',
}

function isLoopbackHost(host) {
  return host === 'localhost' || host === '::1' || host.startsWith('127.')
}

/**
 * Config summary handed to the push server for the Studio UI (/api/state).
 * The server stays free of plugin paths and config knowledge: everything it
 * exposes beyond its own counters comes from this snapshot.
 */
function describeConfig(config) {
  return {
    version,
    notify: { enabled: config.notify.enabled, events: config.notify.events },
    interpreters: config.interpreters,
    hooks: config.hooks.map(hook => ({
      name: hook.name,
      enabled: hook.enabled,
      events: hook.events,
      runtime: hook.runtime,
      ...(hook.file !== '' ? { file: hook.file } : {}),
      ...(hook.script !== '' ? { script: hook.script } : {}),
      timeoutMs: hook.timeoutMs,
    })),
  }
}

/**
 * Build the runtime (config, push server, event dispatcher).
 *
 * By default this only constructs — it never touches the ctx lifecycle, so
 * tests can drive it directly. With `options.register: true` it also wires
 * the host lifecycle (the cleanup effect and the event handlers) onto `ctx`;
 * that is what `apply()` uses. The runtime handle is returned in both modes,
 * so tests never depend on the plugin callback's return value (cordis 4.2
 * rejects a returned value — see `apply()`).
 *
 * @param {{
 *   logger?: { info?: Function, warn?: Function, error?: Function },
 *   on?: Function,
 *   effect?: Function,
 * }} ctx
 * @param {Record<string, unknown>} rawConfig
 * @param {{ register?: boolean }} [options]
 * @returns {{
 *   config: ReturnType<typeof normalizeConfig>,
 *   push: PushServer | undefined,
 *   fire: (eventName: string, detail: Record<string, unknown>) => void,
 *   dispose: () => Promise<void> | undefined,
 * }}
 */
export function createRuntime(ctx, rawConfig, options = {}) {
  const config = normalizeConfig(rawConfig)
  const logger = ctx?.logger

  const push = config.enabled && config.push.enabled
    ? new PushServer({
      host: config.push.host,
      port: config.push.port,
      path: config.push.path,
      token: config.push.token,
      logger,
      uiDir: join(PLUGIN_DIR, 'ui'),
      describe: () => describeConfig(config),
    })
    : undefined

  if (push && config.push.token === '' && !isLoopbackHost(config.push.host)) {
    logger?.warn?.(
      `event-hooks: push server is open on ${config.push.host}:${config.push.port} without a token; `
      + 'set push.token to require Authorization',
    )
  }

  let disposed = false
  function dispose() {
    if (disposed) return undefined
    disposed = true
    return push ? push.stop() : undefined
  }

  const resolveFile = file => (isAbsolute(file) ? file : resolve(PLUGIN_DIR, file))

  function fire(eventName, detail) {
    if (!config.enabled) return

    // Compute the notification first so hooks always see the same title/body
    // that the phone would receive (DSH_TITLE / DSH_BODY).
    const message = notificationFor(eventName, detail)
    const hookDetail = {
      ...detail,
      title: message?.title ?? '',
      body: message?.content ?? '',
    }

    const matches = config.hooks.filter(hook => hook.enabled && hook.events.includes(eventName))
    for (const hook of matches) {
      runHook(hook, hookDetail, config, { resolveFile, logger })
        .then(result => {
          if (result.timedOut) {
            logger?.warn?.(`event-hooks: hook ${hook.name} timed out after ${hook.timeoutMs}ms`)
            return
          }
          if (result.code !== 0) {
            logger?.warn?.(
              `event-hooks: hook ${hook.name} exited with ${result.code ?? result.signal}: ${clip(result.stderr, 400)}`,
            )
          }
        })
        .catch(error => {
          logger?.error?.(`event-hooks: hook ${hook.name} failed: ${error.message}`)
        })
    }

    if (!config.notify.enabled || !config.notify.events.includes(eventName)) return
    if (!push) return
    if (message === undefined) return
    try {
      const result = push.publish(message)
      if (result.delivered === 0) {
        logger?.info?.('event-hooks: no phone connected; notification dropped')
      }
    } catch (error) {
      logger?.warn?.(`event-hooks: push failed: ${error.message}`)
    }
  }

  const runtime = { config, push, fire, dispose }
  if (options.register === true && config.enabled) registerLifecycle(ctx, runtime)
  return runtime
}

/**
 * Wire the host lifecycle for an already-built runtime: one cleanup effect
 * (starts the push server, disposes on unload) plus the three event handlers.
 *
 * The effect callback returns a disposer function, and that disposer may
 * return a promise — both are legal cordis 4.2 Effect shapes (`Effect` in
 * vendor/cordis/src/fiber.ts: a Disposable, a Promise of one, or an iterable
 * yielding them). Never return a plain object from an effect body.
 *
 * @param {{ logger?: object, on: Function, effect: Function }} ctx
 * @param {ReturnType<typeof createRuntime>} runtime
 */
function registerLifecycle(ctx, runtime) {
  const logger = ctx.logger

  ctx.effect(() => {
    if (runtime.push) {
      runtime.push.start().catch(error => {
        logger?.error?.(`event-hooks: push server failed to start: ${error.message}`)
      })
    }
    return () => runtime.dispose()
  })

  ctx.on('session/event', (session, event) => {
    if (event.type !== 'turn/end') return
    const origin = session.header.origin
    if (!runtime.config.includeSubagents && origin === 'subagent') return
    const reason = event.data.reason
    if (reason?.kind === 'forked') return

    const kind = reason?.kind
    const eventName = kind !== undefined && Object.hasOwn(END_REASON_EVENTS, kind)
      ? END_REASON_EVENTS[kind]
      : undefined
    if (eventName === undefined) return

    const sessionCwd = session.header.cwd ?? ''
    runtime.fire(eventName, {
      event: eventName,
      sessionId: session.id,
      sessionCwd,
      turn: event.data.turn,
      reason: kind ?? '',
      ...(kind === 'aborted' ? { cancelKind: reason.reason?.kind ?? 'legacy' } : {}),
      error: kind === 'error' ? clip(reason.error?.message ?? '', 300) : '',
      time: new Date().toISOString(),
    })
  })

  ctx.on('user-questions/request', (request, next) => {
    try {
      const first = request.questions?.[0]
      runtime.fire('needs-input', {
        event: 'needs-input',
        sessionId: request.agent?.id ?? '',
        sessionCwd: '',
        turn: undefined,
        reason: 'question',
        question: first?.question ?? first?.header ?? '',
        questions: (request.questions ?? []).map(item => item.question),
        time: new Date().toISOString(),
      })
    } catch (error) {
      logger?.warn?.(`event-hooks: needs-input dispatch failed: ${error.message}`)
    }
    return next()
  })

  ctx.on('approval/request', (request, next) => {
    try {
      runtime.fire('needs-approval', {
        event: 'needs-approval',
        sessionId: request.agent?.id ?? '',
        sessionCwd: '',
        turn: undefined,
        reason: request.displayReason?.en ?? request.reason ?? '',
        tool: request.toolName,
        time: new Date().toISOString(),
      })
    } catch (error) {
      logger?.warn?.(`event-hooks: needs-approval dispatch failed: ${error.message}`)
    }
    return next()
  })
}

/**
 * Plugin entry point. Registers everything and returns nothing on purpose:
 * cordis 4.2 validates the plugin callback's return value as an Effect
 * (vendor/cordis/src/fiber.ts, `Fiber._execute`), and a plain object — like
 * the runtime handle — throws `TypeError: Invalid effect` and leaves the
 * plugin fiber FAILED. `undefined` is the legal "no disposer" return.
 */
export function apply(ctx, rawConfig) {
  createRuntime(ctx, rawConfig, { register: true })
}

function notificationFor(eventName, detail) {
  const title = TITLES[eventName]
  if (title === undefined) return undefined
  const where = basename(detail.sessionCwd)
  let content
  switch (eventName) {
    case 'turn-complete':
      content = where === '' ? `第 ${detail.turn} 轮已完成` : `${where} · 第 ${detail.turn} 轮已完成`
      break
    case 'turn-error':
      content = clip(detail.error || '本轮执行出错，请回 DSH 查看', 160)
      break
    case 'turn-aborted':
      content = where === '' ? '本轮已中止' : `${where} · 本轮已中止`
      break
    case 'turn-max-tokens':
      content = where === '' ? `第 ${detail.turn} 轮触及输出上限` : `${where} · 第 ${detail.turn} 轮触及输出上限`
      break
    case 'turn-blocked':
      content = where === '' ? '本轮被阻塞' : `${where} · 本轮被阻塞`
      break
    case 'needs-input':
      content = clip(detail.question || 'DSH 正在等待你的选择', 160)
      break
    case 'needs-approval':
      content = clip([detail.tool, detail.reason].filter(Boolean).join(' · ') || '有操作等待你的授权', 160)
      break
    default:
      content = ''
  }
  return { title, content, sessionId: detail.sessionId || undefined }
}

function basename(path) {
  if (!path) return ''
  const parts = String(path).split(/[\\/]/).filter(Boolean)
  return parts.length === 0 ? '' : parts[parts.length - 1]
}
