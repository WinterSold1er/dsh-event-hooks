import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:net'
import { connect } from 'node:net'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply, createRuntime } from '../index.js'

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'

/** Minimal RFC 6455 client over a raw socket (no third-party deps). */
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

function readMessage(state) {
  return readFrame(state).then(frame => {
    assert.equal(frame.opcode, 0x1)
    return JSON.parse(frame.payload.toString('utf8'))
  })
}

/** A ctx double: collects handlers, runs effects eagerly, records log lines. */
function fakeCtx() {
  const handlers = new Map()
  const cleanups = []
  const logs = { info: [], warn: [], error: [] }
  return {
    handlers,
    cleanups,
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
    effect(fn) {
      const cleanup = fn()
      cleanups.push(cleanup)
      return cleanup
    },
  }
}

function baseConfig(overrides = {}) {
  return {
    push: { host: '127.0.0.1', port: 0, token: '' },
    ...overrides,
  }
}

function sessionEventHandlers(ctx) {
  const list = ctx.handlers.get('session/event')
  assert.ok(list && list.length === 1, 'session/event handler must be registered once')
  return list[0]
}

/** Run every collected cleanup; dispose must be idempotent and the port must free up. */
async function cleanup(ctx, runtime) {
  for (const fn of ctx.cleanups) await fn?.()
  if (!runtime) return
  await runtime.dispose()
  assert.equal(runtime.dispose(), undefined, 'dispose must be idempotent')
  if (runtime.push) await expectPortFreed(runtime.push.port)
}

/** Assert the port is free by re-binding it (fails if the server is still up). */
async function expectPortFreed(port) {
  await new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => server.close(() => resolve()))
  })
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/** Poll `predicate` until true; throw when the deadline passes. */
async function waitFor(predicate, description, timeoutMs = 2_000) {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${description}`)
    await delay(20)
  }
}

test('host: turn/end completed and error map to phone notifications', async () => {
  const ctx = fakeCtx()
  // turn-error is not in the default notify list; subscribe explicitly.
  let runtime
  try {
    runtime = createRuntime(ctx, baseConfig({ notify: { events: ['turn-complete', 'turn-error'] } }), { register: true })
    await runtime.push.start()
    const client = await connectWs(runtime.push.port)
    try {
      const onSessionEvent = sessionEventHandlers(ctx)
      const session = { id: 's1', header: { origin: 'main', cwd: '/home/csy/project' } }

      onSessionEvent(session, { type: 'turn/end', data: { turn: 2, reason: { kind: 'completed' } } })
      const completed = await readMessage(client)
      assert.equal(completed.title, 'DSH 会话完成')
      assert.match(completed.content, /project/)
      assert.match(completed.content, /第 2 轮已完成/)

      onSessionEvent(session, {
        type: 'turn/end',
        data: { turn: 3, reason: { kind: 'error', error: { message: 'provider exploded' } } },
      })
      const errored = await readMessage(client)
      assert.equal(errored.title, 'DSH 会话出错')
      assert.match(errored.content, /provider exploded/)
    } finally {
      client.socket.destroy()
    }
  } finally {
    await cleanup(ctx, runtime)
  }
})

test('host: max-tokens and blocked map to new events; default notify excludes them', async () => {
  const ctx = fakeCtx()
  let runtime
  try {
    runtime = createRuntime(ctx, baseConfig(), { register: true })
    await runtime.push.start()
    const port = runtime.push.port
    const client = await connectWs(port)
    try {
      assert.ok(!runtime.config.notify.events.includes('turn-max-tokens'))
      assert.ok(!runtime.config.notify.events.includes('turn-blocked'))

      const onSessionEvent = sessionEventHandlers(ctx)
      const session = { id: 's1', header: { origin: 'main', cwd: '' } }
      onSessionEvent(session, { type: 'turn/end', data: { turn: 1, reason: { kind: 'max-tokens' } } })
      onSessionEvent(session, { type: 'turn/end', data: { turn: 2, reason: { kind: 'blocked' } } })
      await delay(150)
      // Default notify.events must not push these; nothing may arrive.
      assert.equal(client.buffer.length, 0, `unexpected push bytes: ${client.buffer.toString('utf8')}`)
    } finally {
      client.socket.destroy()
    }
  } finally {
    await cleanup(ctx, runtime)
  }

  // With explicit notify subscriptions the same events do map to titles.
  const ctx2 = fakeCtx()
  let runtime2
  try {
    runtime2 = createRuntime(ctx2, baseConfig({ notify: { events: ['turn-max-tokens', 'turn-blocked'] } }), { register: true })
    await runtime2.push.start()
    const client2 = await connectWs(runtime2.push.port)
    try {
      const onSessionEvent = sessionEventHandlers(ctx2)
      const session = { id: 's2', header: { origin: 'main', cwd: '/tmp/proj' } }
      onSessionEvent(session, { type: 'turn/end', data: { turn: 7, reason: { kind: 'max-tokens' } } })
      const maxTokens = await readMessage(client2)
      assert.equal(maxTokens.title, 'DSH 会话触及输出上限')

      onSessionEvent(session, { type: 'turn/end', data: { turn: 8, reason: { kind: 'blocked' } } })
      const blocked = await readMessage(client2)
      assert.equal(blocked.title, 'DSH 会话被阻塞')
    } finally {
      client2.socket.destroy()
    }
  } finally {
    await cleanup(ctx2, runtime2)
  }
})

test('host: subagent turns are not pushed by default', async () => {
  const ctx = fakeCtx()
  let runtime
  try {
    runtime = createRuntime(ctx, baseConfig(), { register: true })
    await runtime.push.start()
    const client = await connectWs(runtime.push.port)
    try {
      const onSessionEvent = sessionEventHandlers(ctx)
      onSessionEvent(
        { id: 's1', header: { origin: 'subagent', cwd: '' } },
        { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
      )
      await delay(150)
      assert.equal(client.buffer.length, 0, 'subagent turn must not be pushed')
    } finally {
      client.socket.destroy()
    }
  } finally {
    await cleanup(ctx, runtime)
  }
})

test('host: user-questions and approval handlers return next() result', async () => {
  const ctx = fakeCtx()
  let runtime
  try {
    runtime = createRuntime(ctx, baseConfig(), { register: true })
    await runtime.push.start()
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
  } finally {
    await cleanup(ctx, runtime)
  }
})

test('host: configured hooks receive payload with title/body and cancelKind', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'event-hooks-'))
  const completeFile = join(dir, 'complete.json')
  const abortedFile = join(dir, 'aborted.json')
  const maxFile = join(dir, 'max.json')
  const envFile = join(dir, 'env.txt')
  const ctx = fakeCtx()
  let runtime
  try {
    runtime = createRuntime(ctx, baseConfig({
      hooks: [
        { name: 'echo-complete', events: ['turn-complete'], runtime: 'shell', script: `cat > '${completeFile}'` },
        { name: 'echo-aborted', events: ['turn-aborted'], runtime: 'shell', script: `cat > '${abortedFile}'` },
        { name: 'echo-max', events: ['turn-max-tokens'], runtime: 'shell', script: `cat > '${maxFile}'` },
        {
          name: 'echo-env',
          events: ['turn-complete'],
          runtime: 'shell',
          script: `printf '%s\\n%s\\n' "$DSH_TITLE" "$DSH_BODY" > '${envFile}'`,
        },
      ],
    }), { register: true })
    await runtime.push.start()
    const onSessionEvent = sessionEventHandlers(ctx)
    const session = { id: 's1', header: { origin: 'main', cwd: '/tmp/proj' } }
    onSessionEvent(session, { type: 'turn/end', data: { turn: 4, reason: { kind: 'completed' } } })
    onSessionEvent(session, {
      type: 'turn/end',
      data: { turn: 5, reason: { kind: 'aborted', reason: { kind: 'hook', detail: 'user stopped' } } },
    })
    onSessionEvent(session, { type: 'turn/end', data: { turn: 6, reason: { kind: 'max-tokens' } } })

    await waitForNonEmptyFiles([completeFile, abortedFile, maxFile, envFile])

    const complete = JSON.parse(await readFile(completeFile, 'utf8'))
    assert.equal(complete.event, 'turn-complete')
    assert.equal(complete.title, 'DSH 会话完成')
    assert.ok(complete.body.length > 0, 'payload body must be populated')

    const aborted = JSON.parse(await readFile(abortedFile, 'utf8'))
    assert.equal(aborted.event, 'turn-aborted')
    assert.equal(aborted.cancelKind, 'hook')

    const max = JSON.parse(await readFile(maxFile, 'utf8'))
    assert.equal(max.event, 'turn-max-tokens')
    assert.equal(max.title, 'DSH 会话触及输出上限')

    const envLines = (await readFile(envFile, 'utf8')).split('\n')
    assert.equal(envLines[0], 'DSH 会话完成', 'DSH_TITLE must be populated')
    assert.ok(envLines[1].length > 0, 'DSH_BODY must be populated')
  } finally {
    await cleanup(ctx, runtime)
  }
})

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

test('host: warns once when the push server is open on a non-loopback host without a token', () => {
  const warnings = []
  const spyCtx = { logger: { warn: message => warnings.push(message) } }
  createRuntime(spyCtx, { push: { host: '0.0.0.0', port: 0, token: '' } })
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /without a token/)

  createRuntime(spyCtx, { push: { host: '127.0.0.1', port: 0, token: '' } })
  createRuntime(spyCtx, { push: { host: 'localhost', port: 0, token: '' } })
  createRuntime(spyCtx, { push: { host: '0.0.0.0', port: 0, token: 'secret' } })
  assert.equal(warnings.length, 1, 'loopback or tokened configs must not warn')
})

test('host: disabled config registers nothing and starts no server', () => {
  const ctx = fakeCtx()
  const returned = apply(ctx, { enabled: false, push: { host: '127.0.0.1', port: 0 } })
  assert.equal(returned, undefined)
  assert.equal(ctx.handlers.size, 0)
  assert.equal(ctx.cleanups.length, 0)

  const runtime = createRuntime(ctx, { enabled: false, push: { host: '127.0.0.1', port: 0 } })
  assert.equal(runtime.push, undefined)
  assert.equal(runtime.dispose(), undefined)
})

test('regression: apply returns undefined and still wires the full lifecycle', async () => {
  // cordis 4.2 (vendor/cordis/src/fiber.ts, Fiber._execute) validates the
  // plugin callback's return value as an Effect: undefined/null is allowed,
  // a disposer or an iterable of disposers is allowed, and any other value —
  // including a plain object like the old runtime handle — throws
  // TypeError('Invalid effect') and leaves the plugin fiber FAILED.
  const ctx = fakeCtx()
  let port
  try {
    const returned = apply(ctx, baseConfig())
    assert.equal(returned, undefined, 'apply must not return the runtime object')

    // All three event handlers registered.
    assert.equal(ctx.handlers.get('session/event')?.length, 1)
    assert.equal(ctx.handlers.get('user-questions/request')?.length, 1)
    assert.equal(ctx.handlers.get('approval/request')?.length, 1)

    // The cleanup effect registered, and running it started the push server
    // (PushServer logs once the OS-assigned port is listening).
    assert.equal(ctx.cleanups.length, 1)
    await waitFor(
      () => ctx.logs.info.some(message => message.includes('push server listening')),
      'the apply effect to start the push server',
    )
    const listening = ctx.logs.info.find(message => message.includes('push server listening'))
    const match = listening.match(/:(\d+)\//)
    assert.ok(match, `listening log must carry the bound port: ${listening}`)
    port = Number(match[1])
  } finally {
    // The disposer tears the runtime down without throwing — and runs even
    // when an assertion above failed, so the server never outlives the test.
    for (const fn of ctx.cleanups) await fn?.()
    if (port !== undefined) await expectPortFreed(port)
  }
})
