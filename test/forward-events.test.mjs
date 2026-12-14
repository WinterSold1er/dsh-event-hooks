import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Live delivery tests for the shipped forward-events hook.
 *
 * The script is extracted from cordis.patch.yml with the same line-walk
 * rules the patch compatibility test uses (hooks item at 10-space indent,
 * entry keys at 12, block-scalar content deeper than that), then really
 * executed with the configured python interpreter against a local HTTP
 * sink. Every assertion checks bytes the sink actually received (or the
 * child's real exit code / stderr) — nothing is mocked.
 */

const PATCH_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'cordis.patch.yml')
const PYTHON = '/usr/bin/python3'

// ---------------------------------------------------------------------------
// Hook extraction — same shape rules as test/patch.test.mjs, kept local so
// the two files stay independent.
// ---------------------------------------------------------------------------

function extractFirstHook(patch) {
  const lines = patch.split('\n')
  const hooksIndex = lines.findIndex(line => /^ {8}hooks:\s*$/.test(line))
  assert.notEqual(hooksIndex, -1, 'patch must declare a hooks: list at config level')

  let start = -1
  for (let i = hooksIndex + 1; i < lines.length; i++) {
    const line = lines[i]
    if (line.trim() === '' || /^\s*#/.test(line)) continue
    if (!/^ {10}\S/.test(line)) break // left the hooks list
    if (/^ {10}- name:\s*/.test(line)) { start = i; break }
  }
  assert.notEqual(start, -1, 'patch must ship at least one hook entry')

  const keyLine = lines[start].replace(/^ {10}- /, '')
  const keyMatch = keyLine.match(/^(\w+):\s*(.*)$/)
  assert.ok(keyMatch, `first key of the hook entry must parse: ${keyLine}`)
  const hook = {}
  let currentKey = keyMatch[1]
  hook[currentKey] = keyMatch[2] === '' ? '' : keyMatch[2]

  const contentIndent = /^ {10}- /.test(lines[start]) ? 12 : 0
  let i = start + 1
  while (i < lines.length) {
    const line = lines[i]
    if (line.trim() === '' || /^\s*#/.test(line)) { i++; continue }
    const indent = line.length - line.trimStart().length
    if (indent < contentIndent) break // next entry or end of hooks list
    const match = line.match(/^ {12}(\w+):\s*(.*)$/)
    if (match) {
      currentKey = match[1]
      hook[currentKey] = match[2] === '' ? '' : match[2]
      if (match[2].trim() === '|') {
        const body = []
        let j = i + 1
        let base = null
        while (j < lines.length) {
          const cur = lines[j]
          if (cur.trim() === '') { body.push(''); j++; continue }
          const curIndent = cur.length - cur.trimStart().length
          if (curIndent <= 12) break
          if (base === null) base = curIndent
          body.push(cur.slice(Math.min(curIndent, base)))
          j++
        }
        while (body.length > 0 && body[body.length - 1] === '') body.pop()
        hook[currentKey] = body.join('\n')
        i = j
        continue
      }
    }
    i++
  }

  for (const [key, value] of Object.entries(hook)) {
    if (typeof value === 'string' && /^\[.*\]$/.test(value.trim())) {
      hook[key] = value.trim().slice(1, -1).split(',').map(item => item.trim().replace(/^['"]|['"]$/g, '')).filter(item => item !== '')
    }
  }
  if (hook.timeoutMs !== undefined) hook.timeoutMs = Number(hook.timeoutMs)
  return hook
}

// ---------------------------------------------------------------------------
// Running the script exactly like lib/executor.js does: `python -c script`,
// DSH_* event vars in the environment, JSON payload on stdin.
// ---------------------------------------------------------------------------

const BASE_EVENT_ENV = {
  DSH_EVENT: 'turn-complete',
  DSH_SESSION_ID: 'test-session',
  DSH_SESSION_CWD: '/home/csy/work',
  DSH_TURN: '3',
  DSH_REASON: '',
  DSH_SUMMARY: '',
  DSH_TIME: '',
}

function runScript(script, overrides = {}) {
  const env = { ...process.env, ...BASE_EVENT_ENV }
  // Inherited DSH_NOTIFY_* from the host environment must never leak into
  // a test; overrides below are the only source of truth.
  for (const key of Object.keys(env)) {
    if (key.startsWith('DSH_NOTIFY_')) delete env[key]
  }
  Object.assign(env, overrides)

  return new Promise((resolve, reject) => {
    const started = Date.now()
    const child = spawn(PYTHON, ['-c', script], { env, stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', chunk => { stdout += chunk })
    child.stderr.on('data', chunk => { stderr += chunk })
    child.on('error', reject)
    child.on('close', code => resolve({
      code,
      stdout,
      stderr,
      durationMs: Date.now() - started,
    }))
    child.stdin.end('{}')
  })
}

// ---------------------------------------------------------------------------
// A real local HTTP sink that records what was actually received.
// ---------------------------------------------------------------------------

function startSink() {
  const received = []
  const server = createServer((req, res) => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      received.push({
        method: req.method,
        url: req.url,
        contentType: req.headers['content-type'] ?? '',
        body: Buffer.concat(chunks).toString('utf8'),
      })
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end('{"ok":true}')
    })
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve({
      server,
      port: server.address().port,
      received,
    }))
  })
}

async function stopSink(sink) {
  await new Promise(resolve => sink.server.close(resolve))
}

/** Reserve a port, then close the listener so nothing is on it anymore. */
async function deadPort() {
  const sink = await startSink()
  const port = sink.port
  await stopSink(sink)
  return port
}

// ---------------------------------------------------------------------------

test('forward-events: default delivery carries title/content/targetPackage/source', async t => {
  if (!existsSync(PYTHON)) { t.skip(`${PYTHON} not available`); return }
  const patch = await readFile(PATCH_PATH, 'utf8')
  const hook = extractFirstHook(patch)
  assert.equal(hook.name, 'forward-events')
  assert.equal(hook.runtime, 'python')
  assert.equal(hook.timeoutMs, 8000)

  const sink = await startSink()
  try {
    const result = await runScript(hook.script, {
      // The default URL points at the user's real service; tests must never
      // touch it, so the endpoint is redirected to the local sink while the
      // target package / source stay at their shipped defaults.
      DSH_NOTIFY_URL: `http://127.0.0.1:${sink.port}/send`,
      DSH_EVENT: 'turn-complete',
      DSH_SUMMARY: '已完成重构',
    })
    assert.equal(result.code, 0, `hook must exit 0, stderr: ${result.stderr}`)
    assert.equal(result.stdout, '', 'hook must stay quiet on stdout')
    assert.equal(result.stderr, '', 'a successful delivery must not write to stderr')

    assert.equal(sink.received.length, 1, 'exactly one POST must arrive')
    const hit = sink.received[0]
    assert.equal(hit.method, 'POST')
    assert.equal(hit.url, '/send')
    assert.equal(hit.contentType, 'application/json')

    const body = JSON.parse(hit.body)
    assert.equal(body.title, 'DSH · 回合完成')
    assert.equal(body.content, '已完成重构')
    assert.equal(body.targetPackage, 'com.wintersold1er.dshportal')
    assert.equal(body.source, 'dsh-event-hooks')
  } finally {
    await stopSink(sink)
  }
})

test('forward-events: title mapping and content fallback stay intact', async t => {
  if (!existsSync(PYTHON)) { t.skip(`${PYTHON} not available`); return }
  const patch = await readFile(PATCH_PATH, 'utf8')
  const hook = extractFirstHook(patch)

  const sink = await startSink()
  try {
    const url = `http://127.0.0.1:${sink.port}/send`

    // needs-input keeps the question text as content.
    let result = await runScript(hook.script, {
      DSH_NOTIFY_URL: url,
      DSH_EVENT: 'needs-input',
      DSH_SUMMARY: '选择哪个方案？',
    })
    assert.equal(result.code, 0)
    let body = JSON.parse(sink.received.at(-1).body)
    assert.equal(body.title, 'DSH · 需要输入')
    assert.equal(body.content, '选择哪个方案？')

    // needs-approval falls back to cwd + turn when the summary is empty.
    result = await runScript(hook.script, {
      DSH_NOTIFY_URL: url,
      DSH_EVENT: 'needs-approval',
      DSH_SUMMARY: '',
    })
    assert.equal(result.code, 0)
    body = JSON.parse(sink.received.at(-1).body)
    assert.equal(body.title, 'DSH · 需要审批')
    assert.equal(body.content, '/home/csy/work · 第 3 轮')

    // An event outside the short-name map passes its raw name through.
    result = await runScript(hook.script, {
      DSH_NOTIFY_URL: url,
      DSH_EVENT: 'turn-error',
      DSH_SUMMARY: '',
    })
    assert.equal(result.code, 0)
    body = JSON.parse(sink.received.at(-1).body)
    assert.equal(body.title, 'DSH · turn-error')
  } finally {
    await stopSink(sink)
  }
})

test('forward-events: DSH_NOTIFY_URL / DSH_NOTIFY_TARGET_PACKAGE / DSH_NOTIFY_SOURCE override the defaults', async t => {
  if (!existsSync(PYTHON)) { t.skip(`${PYTHON} not available`); return }
  const patch = await readFile(PATCH_PATH, 'utf8')
  const hook = extractFirstHook(patch)

  const sink = await startSink()
  try {
    const result = await runScript(hook.script, {
      DSH_NOTIFY_URL: `http://127.0.0.1:${sink.port}/relay`,
      DSH_NOTIFY_TARGET_PACKAGE: 'com.example.pushclient',
      DSH_NOTIFY_SOURCE: 'ci-run',
    })
    assert.equal(result.code, 0, `hook must exit 0, stderr: ${result.stderr}`)
    assert.equal(sink.received.length, 1)
    assert.equal(sink.received[0].url, '/relay', 'the overridden URL must be used')

    const body = JSON.parse(sink.received[0].body)
    assert.equal(body.targetPackage, 'com.example.pushclient')
    assert.equal(body.source, 'ci-run')
    // title/content semantics survive the override.
    assert.equal(body.title, 'DSH · 回合完成')
  } finally {
    await stopSink(sink)
  }
})

test('forward-events: unreachable sink still exits 0 with one stderr reason', async t => {
  if (!existsSync(PYTHON)) { t.skip(`${PYTHON} not available`); return }
  const patch = await readFile(PATCH_PATH, 'utf8')
  const hook = extractFirstHook(patch)

  const port = await deadPort()
  const result = await runScript(hook.script, {
    DSH_NOTIFY_URL: `http://127.0.0.1:${port}/send`,
  })

  assert.equal(result.code, 0, 'a failing hook must never affect DSH: exit stays 0')
  assert.equal(result.stdout, '')
  const lines = result.stderr.split('\n').filter(line => line !== '')
  assert.equal(lines.length, 1, `exactly one short stderr line expected, got: ${JSON.stringify(result.stderr)}`)
  assert.match(lines[0], /^forward-events: /, 'the stderr line must identify the hook')
  assert.ok(result.durationMs < 8000, `must fail fast within the hook timeout (took ${result.durationMs}ms)`)
})

test('forward-events: the stderr reason never carries URL credentials', async t => {
  if (!existsSync(PYTHON)) { t.skip(`${PYTHON} not available`); return }
  const patch = await readFile(PATCH_PATH, 'utf8')
  const hook = extractFirstHook(patch)

  const port = await deadPort()
  const result = await runScript(hook.script, {
    // Userinfo and a query token in the URL must never reach the log line.
    DSH_NOTIFY_URL: `http://user:secretpass@127.0.0.1:${port}/send?token=abc123`,
  })

  assert.equal(result.code, 0)
  assert.ok(!result.stderr.includes('secretpass'), `stderr leaked URL userinfo: ${result.stderr}`)
  assert.ok(!result.stderr.includes('abc123'), `stderr leaked a query token: ${result.stderr}`)
  assert.match(result.stderr, /^forward-events: /m)
})