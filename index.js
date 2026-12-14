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
 * DSH_* environment variables). Phone delivery and every other side effect
 * live in the hooks the user configures. The plugin's only network surface is
 * an owner-only JSON route set (`/plugin/event-hooks`, see lib/ui-routes.js)
 * that backs the in-DSH settings panel: status, a manual hook test run, and a
 * test notification delivered through the user's own `service.url`. The
 * in-memory ring buffer of recent hook runs (runtime.recent() /
 * runtime.recentVersion) is that panel's data source.
 */

import { readFileSync } from 'node:fs'
import { isAbsolute, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizeConfig } from './lib/config.js'
import { runHook } from './lib/executor.js'
import { clip } from './lib/text.js'
import { createUiHandler, UI_ROUTE_PATH } from './lib/ui-routes.js'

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

const END_REASON_EVENTS = {
  completed: 'turn-complete',
  error: 'turn-error',
  aborted: 'turn-aborted',
  'max-tokens': 'turn-max-tokens',
  blocked: 'turn-blocked',
}

// Ring buffer bounds for the recent-run history: the newest RECENT_LIMIT
// hook runs are kept, output tails clipped to TAIL_CHARS characters.
const RECENT_LIMIT = 50
const TAIL_CHARS = 300

function tail(text, limit) {
  const str = String(text ?? '')
  return str.length <= limit ? str : str.slice(str.length - limit)
}

/**
 * Build the runtime (config, event dispatcher, recent-run ring buffer).
 *
 * By default this only constructs — it never touches the ctx lifecycle, so
 * tests can drive it directly. With `options.register: true` it also wires
 * the three event handlers onto `ctx`; that is what `apply()` uses. The
 * runtime handle is returned in both modes, so tests never depend on the
 * plugin callback's return value (cordis 4.2 rejects a returned value — see
 * `apply()`).
 *
 * @param {{
 *   logger?: { info?: Function, warn?: Function, error?: Function },
 *   on?: Function,
 * }} ctx
 * @param {Record<string, unknown>} rawConfig
 * @param {{ register?: boolean }} [options]
 * @returns {{
 *   config: ReturnType<typeof normalizeConfig>,
 *   fire: (eventName: string, detail: Record<string, unknown>) => void,
 *   recent: () => Array<Record<string, unknown>>,
 *   recentVersion: number,
 *   testRun: (hookName: string) => Promise<Record<string, unknown> | null>,
 * }}
 */
export function createRuntime(ctx, rawConfig, options = {}) {
  const config = normalizeConfig(rawConfig)
  const logger = ctx?.logger
  const resolveFile = file => (isAbsolute(file) ? file : resolve(PLUGIN_DIR, file))

  // In-memory ring buffer of recent hook runs — the data source for the
  // built-in DSH settings panel. Pure memory: it leaves this process only
  // through the owner-only UI routes registered in apply().
  const runs = []
  let recentVersion = 0
  let nextRunId = 1

  function record(entry) {
    const full = { id: nextRunId, ...entry }
    runs.push(full)
    nextRunId += 1
    if (runs.length > RECENT_LIMIT) runs.splice(0, runs.length - RECENT_LIMIT)
    recentVersion += 1
    return full
  }

  function fire(eventName, detail) {
    if (!config.enabled) return

    const matches = config.hooks.filter(hook => hook.enabled && hook.events.includes(eventName))
    for (const hook of matches) {
      const startedAt = Date.now()
      runHook(hook, detail, config, { resolveFile, logger })
        .then(result => {
          if (result.timedOut) {
            logger?.warn?.(`event-hooks: hook ${hook.name} timed out after ${hook.timeoutMs}ms`)
          } else if (result.code !== 0) {
            logger?.warn?.(
              `event-hooks: hook ${hook.name} exited with ${result.code ?? result.signal}: ${clip(result.stderr, 400)}`,
            )
          }
          record({
            time: new Date().toISOString(),
            event: eventName,
            hook: hook.name,
            runtime: hook.runtime,
            ok: !result.timedOut && result.code === 0,
            code: result.code,
            signal: result.signal,
            timedOut: result.timedOut,
            durationMs: Date.now() - startedAt,
            stdoutTail: tail(result.stdout, TAIL_CHARS),
            stderrTail: tail(result.stderr, TAIL_CHARS),
          })
        })
        .catch(error => {
          logger?.error?.(`event-hooks: hook ${hook.name} failed: ${error.message}`)
          record({
            time: new Date().toISOString(),
            event: eventName,
            hook: hook.name,
            runtime: hook.runtime,
            ok: false,
            code: null,
            signal: null,
            timedOut: false,
            durationMs: Date.now() - startedAt,
            stdoutTail: '',
            stderrTail: tail(error.message, TAIL_CHARS),
          })
        })
    }
  }

  const runtime = {
    config,
    fire,
    /** Snapshot of the ring buffer, oldest first; a copy, never the buffer. */
    recent: () => [...runs],
    get recentVersion() {
      return recentVersion
    },
    testRun,
  }
  if (options.register === true && config.enabled) registerLifecycle(ctx, runtime)
  return runtime

  /**
   * Run one configured hook manually against a sample payload — the settings
   * panel's "Run test" button. The run is recorded in the ring buffer like a
   * real event run, tagged with the event name `test`. Resolves with the
   * recorded entry, or `null` when no hook carries that name. Spawn failures
   * are recorded as failed runs instead of rejecting.
   *
   * @param {string} hookName
   * @returns {Promise<Record<string, unknown> | null>}
   */
  async function testRun(hookName) {
    const hook = config.hooks.find(item => item.name === hookName)
    if (!hook) return null

    const detail = {
      event: 'test',
      sessionId: 'event-hooks-panel',
      sessionCwd: '',
      turn: 0,
      reason: 'manual-test',
      summary: 'Manual test run from the Event hooks panel',
      time: new Date().toISOString(),
    }
    const startedAt = Date.now()
    try {
      const result = await runHook(hook, detail, config, { resolveFile, logger })
      if (result.timedOut) {
        logger?.warn?.(`event-hooks: test run of hook ${hook.name} timed out after ${hook.timeoutMs}ms`)
      } else if (result.code !== 0) {
        logger?.warn?.(
          `event-hooks: test run of hook ${hook.name} exited with ${result.code ?? result.signal}: ${clip(result.stderr, 400)}`,
        )
      }
      return record({
        time: new Date().toISOString(),
        event: 'test',
        hook: hook.name,
        runtime: hook.runtime,
        ok: !result.timedOut && result.code === 0,
        code: result.code,
        signal: result.signal,
        timedOut: result.timedOut,
        durationMs: Date.now() - startedAt,
        stdoutTail: tail(result.stdout, TAIL_CHARS),
        stderrTail: tail(result.stderr, TAIL_CHARS),
      })
    } catch (error) {
      logger?.error?.(`event-hooks: test run of hook ${hook.name} failed: ${error.message}`)
      return record({
        time: new Date().toISOString(),
        event: 'test',
        hook: hook.name,
        runtime: hook.runtime,
        ok: false,
        code: null,
        signal: null,
        timedOut: false,
        durationMs: Date.now() - startedAt,
        stdoutTail: '',
        stderrTail: tail(error.message, TAIL_CHARS),
      })
    }
  }
}

/**
 * Wire the three event handlers for an already-built runtime. Cordis removes
 * ctx.on handlers when the plugin fiber is disposed, and with the push server
 * gone there is no resource to start or stop, so no lifecycle effect is
 * needed.
 *
 * The `summary` field each payload carries is the event's own one-line data
 * (error message, question text, tool + reason) — mirrored into DSH_SUMMARY
 * for hooks. The plugin ships no notification copy of its own.
 *
 * @param {{ logger?: object, on: Function }} ctx
 * @param {ReturnType<typeof createRuntime>} runtime
 */
function registerLifecycle(ctx, runtime) {
  const logger = ctx.logger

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
    const error = kind === 'error' ? clip(reason.error?.message ?? '', 300) : ''
    runtime.fire(eventName, {
      event: eventName,
      sessionId: session.id,
      sessionCwd,
      turn: event.data.turn,
      reason: kind ?? '',
      summary: error,
      ...(kind === 'aborted' ? { cancelKind: reason.reason?.kind ?? 'legacy' } : {}),
      error,
      time: new Date().toISOString(),
    })
  })

  ctx.on('user-questions/request', (request, next) => {
    try {
      const first = request.questions?.[0]
      const question = first?.question ?? first?.header ?? ''
      runtime.fire('needs-input', {
        event: 'needs-input',
        sessionId: request.agent?.id ?? '',
        sessionCwd: '',
        turn: undefined,
        reason: 'question',
        question,
        questions: (request.questions ?? []).map(item => item.question),
        summary: clip(question, 300),
        time: new Date().toISOString(),
      })
    } catch (error) {
      logger?.warn?.(`event-hooks: needs-input dispatch failed: ${error.message}`)
    }
    return next()
  })

  ctx.on('approval/request', (request, next) => {
    try {
      const reason = request.displayReason?.en ?? request.reason ?? ''
      runtime.fire('needs-approval', {
        event: 'needs-approval',
        sessionId: request.agent?.id ?? '',
        sessionCwd: '',
        turn: undefined,
        reason,
        tool: request.toolName,
        summary: clip([request.toolName, reason].filter(Boolean).join(' · '), 300),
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
 *
 * Besides the event handlers, apply registers the owner-only JSON routes
 * backing the in-DSH settings panel (`/plugin/event-hooks`). The webServer
 * service is injected so the panel half degrades gracefully in profiles
 * without a web host: `ctx.inject` simply never fires there.
 */
export function apply(ctx, rawConfig) {
  const runtime = createRuntime(ctx, rawConfig, { register: true })
  ctx.inject(['webServer'], webCtx => {
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'prefix',
      path: UI_ROUTE_PATH,
      auth: 'required',
      handler: createUiHandler(runtime),
    }), 'event-hooks: panel UI routes')
  })
}
