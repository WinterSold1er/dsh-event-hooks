/**
 * Runs one configured hook as a child process.
 *
 * The event payload arrives as JSON on stdin and is also mirrored into
 * `DSH_*` environment variables, so a script can use whichever is convenient.
 * Output is capped and the process group is killed on timeout, which keeps a
 * runaway hook from stalling the DSH host.
 */

import { spawn } from 'node:child_process'

const MAX_OUTPUT_BYTES = 64 * 1024

/**
 * Collect chunks into `chunks` until MAX_OUTPUT_BYTES *bytes* have been
 * stored; later chunks are dropped entirely and the last accepted chunk is
 * truncated to fit exactly. Counting bytes instead of chunk count keeps a
 * chatty hook (e.g. `seq 1 200000`) from growing the buffer without bound.
 */
function makeCappedSink(chunks) {
  let bytes = 0
  return chunk => {
    const room = MAX_OUTPUT_BYTES - bytes
    if (room <= 0) return
    const slice = chunk.length <= room ? chunk : chunk.subarray(0, room)
    chunks.push(slice)
    bytes += slice.length
  }
}

/**
 * @param {Record<string, any>} hook normalized hook entry
 * @param {Record<string, any>} detail event detail
 * @param {{ interpreters: Record<string, string>, environment: Record<string, string>, cwd: string, timeoutMs: number }} defaults
 * @param {{ resolveFile: (file: string) => string, logger?: { warn?: Function, error?: Function } }} options
 * @returns {Promise<{ code: number | null, signal: string | null, stdout: string, stderr: string, timedOut: boolean }>}
 */
export function runHook(hook, detail, defaults, options) {
  const interpreter = defaults.interpreters[hook.runtime]
  if (!interpreter) throw new Error(`event-hooks: no interpreter configured for runtime ${hook.runtime}`)

  const args = hook.file
    ? [options.resolveFile(hook.file), ...hook.args]
    : ['-c', hook.script, ...hook.args]

  const env = {
    ...process.env,
    ...defaults.environment,
    ...hook.env,
    ...environmentFor(detail),
  }

  const cwd = hook.cwd || defaults.cwd || undefined
  const timeoutMs = hook.timeoutMs || defaults.timeoutMs
  const useGroup = process.platform !== 'win32'

  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(interpreter, args, {
        cwd,
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: useGroup,
        windowsHide: true,
      })
    } catch (error) {
      reject(error)
      return
    }

    const stdout = []
    const stderr = []
    const appendStdout = makeCappedSink(stdout)
    const appendStderr = makeCappedSink(stderr)
    let timedOut = false
    let settled = false

    const timer = setTimeout(() => {
      timedOut = true
      kill()
    }, timeoutMs)

    function kill() {
      try {
        if (useGroup && child.pid !== undefined) process.kill(-child.pid, 'SIGKILL')
        else child.kill('SIGKILL')
      } catch {
        // The process already exited between the timeout and the kill.
      }
    }

    child.stdout?.on('data', appendStdout)
    child.stderr?.on('data', appendStderr)

    if (child.stdin) {
      // A hook that exits without reading stdin closes its end of the pipe.
      // The failing write then surfaces as an asynchronous 'error' event on
      // the stdin socket — try/catch around end() cannot see it, and an
      // unhandled 'error' would crash the host process. EPIPE and
      // ERR_STREAM_DESTROYED are the expected case here; anything else is
      // recorded in the stderr summary instead of being thrown.
      child.stdin.on('error', error => {
        if (error.code !== 'EPIPE' && error.code !== 'ERR_STREAM_DESTROYED') {
          appendStderr(Buffer.from(`[stdin write error] ${error.message}\n`, 'utf8'))
        }
      })
    }

    child.on('error', error => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(error)
    })

    child.on('close', (code, signal) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({
        code,
        signal,
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'),
        timedOut,
      })
    })

    try {
      child.stdin?.end(JSON.stringify(detail, null, 2))
    } catch {
      // A hook that exits before reading stdin closes the pipe; the child's
      // exit code still reports what happened.
    }
  })
}

function environmentFor(detail) {
  const env = {
    DSH_EVENT: String(detail.event ?? ''),
    DSH_SESSION_ID: String(detail.sessionId ?? ''),
    DSH_SESSION_CWD: String(detail.sessionCwd ?? ''),
    DSH_TURN: detail.turn === undefined || detail.turn === null ? '' : String(detail.turn),
    DSH_REASON: String(detail.reason ?? ''),
    DSH_SUMMARY: String(detail.summary ?? ''),
    DSH_TIME: String(detail.time ?? ''),
  }
  const payload = JSON.stringify(detail)
  if (payload.length <= 8_000) env.DSH_PAYLOAD = payload
  return env
}
