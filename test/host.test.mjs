import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply, createRuntime } from '../index.js'
import { UI_ROUTE_PATH } from '../lib/ui-routes.js'

/**
 * Host-level tests without any server: a ctx double plus hooks that write
 * their stdin (or environment) into temp files. The plugin ships no network
 * surface since 0.2.0, so nothing is started, bound or torn down here.
 */

/** A ctx double: collects handlers and records log lines. */
function fakeCtx() {
  const handlers = new Map()
  const injects = []
  const logs = { info: [], warn: [], error: [] }
  return {
    handlers,
    injects,
    logs,
    logger: {
      info: message => logs.info.push(message),
      warn: message => logs.warn.push(message),
      error: message => logs.error.push(message),
    },
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, [])
      handlers.get(name).push(fn)
      return () => {}
    },
    inject(services, callback) {
      injects.push({ services, callback })
      return () => {}
    },
  }
}

/** Drive one collected `ctx.inject` callback with a webServer double. */
function driveInject(ctx, services, webCtx) {
  const entry = ctx.injects.find(item => item.services.includes(services))
  assert.ok(entry, `expected an ctx.inject registration for ${services}`)
  entry.callback(webCtx)
}

function sessionEventHandler(ctx) {
  const list = ctx.handlers.get('session/event')
  assert.ok(list && list.length === 1, 'session/event handler must be registered once')
  return list[0]
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/** Poll `predicate` until true; throw when the deadline passes. */
async function waitFor(predicate, description, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${description}`)
    await delay(20)
  }
}

async function waitForNonEmptyFiles(paths, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const ready = await Promise.all(paths.map(async path => {
      try {
        return (await readFile(path, 'utf8')).length > 0
      } catch {
        return false
      }
    }))
    if (ready.every(Boolean)) return
    if (Date.now() > deadline) {
      throw new Error(`hook output files were not written in time: ${paths.join(', ')}`)
    }
    await delay(50)
  }
}

/** Assert a hook never ran: the file is absent or still empty. */
async function expectFileAbsent(path) {
  let content
  try {
    content = await readFile(path, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return
    throw error
  }
  assert.equal(content, '', `the hook must not have run (file exists): ${path}`)
}

test('host: turn/end reasons map to events and hooks receive the full payload', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'event-hooks-'))
  const completeFile = join(dir, 'complete.json')
  const errorFile = join(dir, 'error.json')
  const abortedFile = join(dir, 'aborted.json')
  const maxFile = join(dir, 'max.json')
  const blockedFile = join(dir, 'blocked.json')
  const ctx = fakeCtx()
  createRuntime(ctx, {
    hooks: [
      { name: 'echo-complete', events: ['turn-complete'], runtime: 'shell', script: `cat > '${completeFile}'` },
      { name: 'echo-error', events: ['turn-error'], runtime: 'shell', script: `cat > '${errorFile}'` },
      { name: 'echo-aborted', events: ['turn-aborted'], runtime: 'shell', script: `cat > '${abortedFile}'` },
      { name: 'echo-max', events: ['turn-max-tokens'], runtime: 'shell', script: `cat > '${maxFile}'` },
      { name: 'echo-blocked', events: ['turn-blocked'], runtime: 'shell', script: `cat > '${blockedFile}'` },
    ],
  }, { register: true })

  const onSessionEvent = sessionEventHandler(ctx)
  const session = { id: 's1', header: { origin: 'main', cwd: '/tmp/proj' } }
  onSessionEvent(session, { type: 'turn/end', data: { turn: 2, reason: { kind: 'completed' } } })
  onSessionEvent(session, {
    type: 'turn/end',
    data: { turn: 3, reason: { kind: 'error', error: { message: 'provider exploded' } } },
  })
  onSessionEvent(session, {
    type: 'turn/end',
    data: { turn: 4, reason: { kind: 'aborted', reason: { kind: 'hook', detail: 'user stopped' } } },
  })
  onSessionEvent(session, { type: 'turn/end', data: { turn: 5, reason: { kind: 'max-tokens' } } })
  onSessionEvent(session, { type: 'turn/end', data: { turn: 6, reason: { kind: 'blocked' } } })

  await waitForNonEmptyFiles([completeFile, errorFile, abortedFile, maxFile, blockedFile])

  const complete = JSON.parse(await readFile(completeFile, 'utf8'))
  assert.equal(complete.event, 'turn-complete')
  assert.equal(complete.sessionId, 's1')
  assert.equal(complete.sessionCwd, '/tmp/proj')
  assert.equal(complete.turn, 2)
  assert.equal(complete.reason, 'completed')
  assert.ok(!Number.isNaN(Date.parse(complete.time)), 'payload must carry an ISO time')

  const errored = JSON.parse(await readFile(errorFile, 'utf8'))
  assert.equal(errored.event, 'turn-error')
  assert.match(errored.error, /provider exploded/)
  assert.equal(errored.summary, 'provider exploded', 'summary mirrors the event error')

  const aborted = JSON.parse(await readFile(abortedFile, 'utf8'))
  assert.equal(aborted.event, 'turn-aborted')
  assert.equal(aborted.cancelKind, 'hook')

  const max = JSON.parse(await readFile(maxFile, 'utf8'))
  assert.equal(max.event, 'turn-max-tokens')

  const blocked = JSON.parse(await readFile(blockedFile, 'utf8'))
  assert.equal(blocked.event, 'turn-blocked')
})

test('host: forked turns and non turn/end events are ignored', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'event-hooks-'))
  const file = join(dir, 'fork.json')
  const ctx = fakeCtx()
  createRuntime(ctx, {
    hooks: [{ name: 'echo', events: ['turn-complete'], runtime: 'shell', script: `cat > '${file}'` }],
  }, { register: true })
  const onSessionEvent = sessionEventHandler(ctx)
  onSessionEvent({ id: 's1', header: { origin: 'main', cwd: '' } }, { type: 'turn/start', data: {} })
  onSessionEvent(
    { id: 's1', header: { origin: 'main', cwd: '' } },
    { type: 'turn/end', data: { turn: 1, reason: { kind: 'forked' } } },
  )
  await delay(300)
  await expectFileAbsent(file)
})

test('host: user-questions and approval handlers dispatch and return next()', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'event-hooks-'))
  const questionFile = join(dir, 'question.json')
  const approvalFile = join(dir, 'approval.json')
  const envFile = join(dir, 'env.txt')
  const ctx = fakeCtx()
  createRuntime(ctx, {
    hooks: [
      { name: 'echo-question', events: ['needs-input'], runtime: 'shell', script: `cat > '${questionFile}'` },
      { name: 'echo-approval', events: ['needs-approval'], runtime: 'shell', script: `cat > '${approvalFile}'` },
      {
        name: 'echo-env',
        events: ['needs-input'],
        runtime: 'shell',
        script: `printf '%s\\n%s\\n' "$DSH_EVENT" "$DSH_SUMMARY" > '${envFile}'`,
      },
    ],
  }, { register: true })

  const sentinel = { decision: 'continue', from: 'next' }
  const questions = ctx.handlers.get('user-questions/request')
  assert.ok(questions && questions.length === 1)
  const questionResult = questions[0](
    { questions: [{ question: 'pick one?' }], agent: { id: 'a1' } },
    () => sentinel,
  )
  assert.equal(questionResult, sentinel, 'needs-input handler must not swallow next()')

  const approvals = ctx.handlers.get('approval/request')
  assert.ok(approvals && approvals.length === 1)
  const approvalResult = approvals[0](
    { toolName: 'bash', reason: 'write outside workspace', agent: { id: 'a1' } },
    () => sentinel,
  )
  assert.equal(approvalResult, sentinel, 'approval handler must not swallow next()')

  await waitForNonEmptyFiles([questionFile, approvalFile, envFile])

  const question = JSON.parse(await readFile(questionFile, 'utf8'))
  assert.equal(question.event, 'needs-input')
  assert.equal(question.question, 'pick one?')
  assert.equal(question.sessionId, 'a1')
  assert.equal(question.summary, 'pick one?', 'summary carries the question text')

  const approval = JSON.parse(await readFile(approvalFile, 'utf8'))
  assert.equal(approval.event, 'needs-approval')
  assert.equal(approval.tool, 'bash')
  assert.equal(approval.reason, 'write outside workspace')
  assert.equal(approval.summary, 'bash · write outside workspace')

  const envLines = (await readFile(envFile, 'utf8')).split('\n')
  assert.equal(envLines[0], 'needs-input', 'DSH_EVENT must be populated')
  assert.equal(envLines[1], 'pick one?', 'DSH_SUMMARY must carry the event summary')
})

test('host: subagent turns are skipped by default and run with includeSubagents', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'event-hooks-'))
  const file = join(dir, 'sub.json')
  const hooks = [{ name: 'echo', events: ['turn-complete'], runtime: 'shell', script: `cat > '${file}'` }]

  const ctx = fakeCtx()
  createRuntime(ctx, { hooks }, { register: true })
  sessionEventHandler(ctx)(
    { id: 's1', header: { origin: 'subagent', cwd: '' } },
    { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
  )
  await delay(300)
  await expectFileAbsent(file)

  const ctx2 = fakeCtx()
  createRuntime(ctx2, { hooks, includeSubagents: true }, { register: true })
  sessionEventHandler(ctx2)(
    { id: 's1', header: { origin: 'subagent', cwd: '' } },
    { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
  )
  await waitForNonEmptyFiles([file])
})

test('host: the ring buffer records completed hook runs with version bumps', async () => {
  const ctx = fakeCtx()
  const runtime = createRuntime(ctx, {
    hooks: [
      { name: 'ok-hook', events: ['turn-complete'], runtime: 'shell', script: 'echo hello' },
      { name: 'chatty-hook', events: ['turn-error'], runtime: 'shell', script: 'printf "x%.0s" $(seq 1 400)' },
      { name: 'failing-hook', events: ['turn-blocked'], runtime: 'shell', script: 'echo boom >&2; exit 3' },
    ],
  })

  assert.equal(runtime.recentVersion, 0)
  assert.deepEqual(runtime.recent(), [])

  runtime.fire('turn-complete', { event: 'turn-complete' })
  runtime.fire('turn-error', { event: 'turn-error' })
  runtime.fire('turn-blocked', { event: 'turn-blocked' })

  await waitFor(() => runtime.recentVersion === 3, 'three hook runs to be recorded')

  // Completion order is not event order (the hooks race), so look entries up
  // by hook name instead of assuming a sequence.
  const byHook = name => {
    const entry = runtime.recent().find(item => item.hook === name)
    assert.ok(entry, `missing ring entry for ${name}`)
    return entry
  }

  assert.equal(runtime.recent().length, 3)
  const ok = byHook('ok-hook')
  const chatty = byHook('chatty-hook')
  const failing = byHook('failing-hook')
  assert.ok(Number.isInteger(ok.id))
  assert.equal(ok.hook, 'ok-hook')
  assert.equal(ok.runtime, 'shell')
  assert.equal(ok.event, 'turn-complete')
  assert.equal(ok.ok, true)
  assert.equal(ok.code, 0)
  assert.equal(ok.signal, null)
  assert.equal(ok.timedOut, false)
  assert.ok(ok.durationMs >= 0)
  assert.ok(!Number.isNaN(Date.parse(ok.time)), 'entry time must be an ISO timestamp')
  assert.equal(ok.stdoutTail, 'hello\n')
  assert.equal(ok.stderrTail, '')

  assert.equal(chatty.ok, true)
  assert.equal(chatty.stdoutTail, 'x'.repeat(300), 'stdout tail must be clipped to 300 chars')

  assert.equal(failing.ok, false)
  assert.equal(failing.code, 3)
  assert.match(failing.stderrTail, /boom/)
  assert.ok(
    ctx.logs.warn.some(message => message.includes('failing-hook')),
    'a non-zero exit must be logged',
  )

  // recent() hands out a copy; the internal buffer keeps its state.
  const snapshot = runtime.recent()
  snapshot.push({ junk: true })
  assert.equal(runtime.recent().length, 3)

  // The version keeps climbing with every recorded run.
  runtime.fire('turn-complete', { event: 'turn-complete' })
  await waitFor(() => runtime.recentVersion === 4, 'the fourth run to bump the version')
  assert.equal(runtime.recent().length, 4)
})

test('host: the ring buffer caps at the most recent 50 runs', async () => {
  const ctx = fakeCtx()
  const runtime = createRuntime(ctx, {
    hooks: [{ name: 'fast', events: ['turn-complete'], runtime: 'shell', script: 'true' }],
  })
  // Fire sequentially (waiting for each run to settle) so completion order
  // equals fire order and the surviving ids are deterministic.
  for (let i = 0; i < 55; i += 1) {
    runtime.fire('turn-complete', { event: 'turn-complete', turn: i })
    await waitFor(() => runtime.recentVersion === i + 1, `run #${i + 1} to complete`, 30_000)
  }
  const recent = runtime.recent()
  assert.equal(recent.length, 50, 'the buffer must hold at most 50 entries')
  assert.equal(recent[0].id, 6, 'the oldest kept entry is run #6')
  assert.equal(recent[49].id, 55)
})

test('host: a spawn failure is logged and recorded as a failed run', async () => {
  const ctx = fakeCtx()
  const runtime = createRuntime(ctx, {
    interpreters: { shell: '/nonexistent/shell' },
    hooks: [{ name: 'broken-hook', events: ['turn-complete'], runtime: 'shell', script: 'true' }],
  })
  runtime.fire('turn-complete', { event: 'turn-complete' })
  await waitFor(() => runtime.recentVersion === 1, 'the failed run to be recorded')
  const [entry] = runtime.recent()
  assert.equal(entry.hook, 'broken-hook')
  assert.equal(entry.ok, false)
  assert.equal(entry.code, null)
  assert.equal(entry.signal, null)
  assert.equal(entry.timedOut, false)
  assert.equal(entry.stdoutTail, '')
  assert.match(entry.stderrTail, /ENOENT/)
  assert.ok(ctx.logs.error.some(message => message.includes('broken-hook')))
})

test('host: disabled config registers no handlers and records nothing', () => {
  const ctx = fakeCtx()
  const returned = apply(ctx, { enabled: false })
  assert.equal(returned, undefined)
  assert.equal(ctx.handlers.size, 0)

  const runtime = createRuntime(ctx, { enabled: false })
  runtime.fire('turn-complete', { event: 'turn-complete' })
  assert.equal(runtime.recentVersion, 0)
  assert.deepEqual(runtime.recent(), [])
})

test('regression: apply returns undefined and registers all three handlers', () => {
  // cordis 4.2 (vendor/cordis/src/fiber.ts, Fiber._execute) validates the
  // plugin callback's return value as an Effect: undefined/null is allowed,
  // a disposer or an iterable of disposers is allowed, and any other value —
  // including a plain object like the runtime handle — throws
  // TypeError('Invalid effect') and leaves the plugin fiber FAILED.
  const ctx = fakeCtx()
  const returned = apply(ctx, {})
  assert.equal(returned, undefined, 'apply must not return the runtime object')
  assert.equal(ctx.handlers.get('session/event')?.length, 1)
  assert.equal(ctx.handlers.get('user-questions/request')?.length, 1)
  assert.equal(ctx.handlers.get('approval/request')?.length, 1)
  // No lifecycle effect is registered anymore: with the push server gone
  // there is nothing to start or stop, and cordis drops ctx.on handlers when
  // the plugin fiber is disposed.
})

test('apply: the panel routes register on webServer when the service exists', () => {
  const ctx = fakeCtx()
  apply(ctx, { hooks: [{ name: 'x', events: ['turn-complete'], script: 'true' }] })

  const routes = []
  const cleanups = []
  const webCtx = {
    webServer: {
      register(route) {
        routes.push(route)
        return () => {}
      },
    },
    effect(fn, label) {
      assert.equal(typeof label, 'string')
      const dispose = fn()
      cleanups.push(dispose)
      return dispose
    },
  }
  driveInject(ctx, 'webServer', webCtx)

  assert.equal(routes.length, 1, 'exactly one route must be registered')
  const [route] = routes
  assert.equal(route.kind, 'prefix')
  assert.equal(route.path, UI_ROUTE_PATH)
  assert.equal(route.auth, 'required')
  assert.equal(typeof route.handler, 'function')
  assert.equal(cleanups.length, 1, 'the registration must be owned by an effect')
})