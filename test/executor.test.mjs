import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runHook } from '../lib/executor.js'

const defaults = {
  interpreters: { shell: '/bin/bash', python: 'python3' },
  environment: { TEST_ENV: 'from-config' },
  cwd: '',
  timeoutMs: 10_000,
}

const options = { resolveFile: file => file }
const detail = {
  event: 'turn-complete',
  sessionId: 's1',
  turn: 3,
  sessionCwd: '/tmp/project',
  summary: 'turn finished cleanly',
}

test('shell hook receives the payload on stdin and DSH_* env vars', async () => {
  const hook = {
    name: 'shell',
    runtime: 'shell',
    script: 'echo "$DSH_EVENT|$DSH_TURN|$TEST_ENV|$DSH_SUMMARY"; cat',
    args: [],
    env: { LOCAL_ENV: 'local' },
    cwd: '',
    timeoutMs: 0,
    events: ['turn-complete'],
    enabled: true,
  }
  const result = await runHook(hook, detail, defaults, options)
  assert.equal(result.code, 0, result.stderr)
  assert.match(result.stdout, /^turn-complete\|3\|from-config\|turn finished cleanly/)
  assert.match(result.stdout, /"sessionId": "s1"/)
})

test('python hook reads JSON from stdin', async () => {
  const hook = {
    name: 'python',
    runtime: 'python',
    script: 'import json,sys; d=json.load(sys.stdin); print(d["sessionCwd"], d["turn"])',
    args: [],
    env: {},
    cwd: '',
    timeoutMs: 0,
    events: ['turn-complete'],
    enabled: true,
  }
  const result = await runHook(hook, detail, defaults, options)
  assert.equal(result.code, 0, result.stderr)
  assert.equal(result.stdout.trim(), '/tmp/project 3')
})

test('hook file runs with the interpreter and receives appended args', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'event-hooks-'))
  const file = join(dir, 'hook.py')
  await writeFile(file, 'import sys; print("args:" + ",".join(sys.argv[1:]))\n', 'utf8')
  const hook = {
    name: 'file',
    runtime: 'python',
    script: '',
    file,
    args: ['one', 'two'],
    env: {},
    cwd: '',
    timeoutMs: 0,
    events: ['turn-complete'],
    enabled: true,
  }
  const result = await runHook(hook, detail, defaults, options)
  assert.equal(result.code, 0, result.stderr)
  assert.equal(result.stdout.trim(), 'args:one,two')
})

test('a hook past its timeout is killed and reported', async () => {
  const hook = {
    name: 'slow',
    runtime: 'shell',
    script: 'sleep 10',
    args: [],
    env: {},
    cwd: '',
    timeoutMs: 300,
    events: ['turn-complete'],
    enabled: true,
  }
  const started = Date.now()
  const result = await runHook(hook, detail, defaults, options)
  assert.equal(result.timedOut, true)
  assert.ok(Date.now() - started < 5_000)
})

test('a missing interpreter rejects instead of hanging', async () => {
  const hook = {
    name: 'missing',
    runtime: 'shell',
    script: 'true',
    args: [],
    env: {},
    cwd: '',
    timeoutMs: 1_000,
    events: ['turn-complete'],
    enabled: true,
  }
  await assert.rejects(
    () => runHook(hook, detail, { ...defaults, interpreters: { shell: '/nonexistent/shell' } }, options),
    /ENOENT/,
  )
})

test('a hook that exits without reading stdin never crashes on async stdin EPIPE', async () => {
  // `true` exits immediately without reading stdin; the oversized payload
  // (256 KiB, well past the 64 KiB pipe buffer) races against the closed
  // pipe, so writes fail with EPIPE. That error arrives as an asynchronous
  // 'error' event on the stdin socket, which a try/catch around end() cannot
  // see — unhandled, it would take down the host process.
  const failures = []
  const onUnhandledRejection = reason => failures.push(reason)
  const onUncaughtException = error => failures.push(error)
  process.on('unhandledRejection', onUnhandledRejection)
  process.on('uncaughtException', onUncaughtException)
  try {
    const bigDetail = {
      event: 'turn-complete',
      sessionId: 's1',
      turn: 3,
      big: 'a'.repeat(256 * 1024),
    }
    const hook = {
      name: 'no-reader',
      runtime: 'shell',
      script: 'true',
      args: [],
      env: {},
      cwd: '',
      timeoutMs: 0,
      events: ['turn-complete'],
      enabled: true,
    }
    for (let run = 0; run < 20; run++) {
      const result = await runHook(hook, bigDetail, defaults, options)
      assert.equal(result.code, 0, `run ${run} exited ${result.code}: ${result.stderr}`)
      assert.equal(result.timedOut, false, `run ${run} should not time out`)
    }
    assert.deepEqual(failures, [], 'stdin EPIPE must not surface as an unhandled error')
  } finally {
    process.off('unhandledRejection', onUnhandledRejection)
    process.off('uncaughtException', onUncaughtException)
  }
})

test('hook output is capped at 64 KiB of bytes, not chunk count', async () => {
  // `seq 1 200000` prints ~1 MB, far past the cap, delivered in many chunks.
  const hook = {
    name: 'chatty',
    runtime: 'shell',
    script: 'seq 1 200000',
    args: [],
    env: {},
    cwd: '',
    timeoutMs: 0,
    events: ['turn-complete'],
    enabled: true,
  }
  const result = await runHook(hook, detail, defaults, options)
  assert.equal(result.timedOut, false)
  assert.equal(result.code, 0, result.stderr)
  assert.ok(result.stdout.length > 0)
  assert.ok(
    result.stdout.length <= 64 * 1024 + 1024,
    `stdout should stay within the 64 KiB cap, got ${result.stdout.length} chars`,
  )
})
