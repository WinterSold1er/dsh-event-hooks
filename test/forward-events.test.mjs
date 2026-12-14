import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Live delivery tests for the DOCUMENTED example hook.
 *
 * The repository ships no active hook, so the real artifact to verify is
 * the example script inside docs/DETAIL.md (the fenced yaml `hooks:`
 * block, `forward-event` entry). This test extracts that script from the
 * documentation, really executes it with /usr/bin/python3 against a local
 * HTTP sink, and checks the bytes the sink actually received plus the
 * child's real exit code / stderr — nothing is mocked, no assertion is
 * vacuous. The example's failure semantics (exit 0, one stderr line) are
 * verified against an unreachable sink too.
 */

const DETAIL_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'DETAIL.md')
const PYTHON = '/usr/bin/python3'

// ---------------------------------------------------------------------------
// Documentation example extraction — parses the fenced yaml block and pulls
// one hook entry out of it (flow lists, scalars, and one `script: |` block).
// ---------------------------------------------------------------------------

function extractYamlBlocks(markdown) {
  const blocks = []
  const lines = markdown.split('\n')
  let open = null
  for (const line of lines) {
    const fence = line.match(/^```(\w*)\s*$/)
    if (fence && open === null) { open = { lang: fence[1], lines: [] }; continue }
    if (fence && open !== null) { blocks.push(open); open = null; continue }
    if (open !== null) open.lines.push(line)
  }
  return blocks
}

function extractHook(block, name) {
  const lines = block.lines
  let start = -1
  for (let i = 0; i < lines.length; i++) {
    if (/^ {2}- name:\s*\S/.test(lines[i])) {
      const entryName = lines[i].match(/^ {2}- name:\s*(\S+)/)[1]
      if (entryName === name) { start = i; break }
    }
  }
  assert.notEqual(start, -1, `the docs example must contain a '${name}' hook entry`)

  const keyLine = lines[start].replace(/^ {2}- /, '')
  const keyMatch = keyLine.match(/^(\w+):\s*(.*)$/)
  assert.ok(keyMatch, `first key of the hook entry must parse: ${keyLine}`)
  const hook = {}
  let currentKey = keyMatch[1]
  hook[currentKey] = keyMatch[2] === '' ? '' : keyMatch[2]

  let i = start + 1
  while (i < lines.length) {
    const line = lines[i]
    if (line.trim() === '' || /^\s*#/.test(line)) { i++; continue }
    const indent = line.length - line.trimStart().length
    if (indent < 4) break // next entry or end of the hooks list
    const match = line.match(/^ {4}(\w+):\s*(.*)$/)
    if (match) {
      currentKey = match[1]
      hook[currentKey] = match[2] === '' ? '' : match[2]
      if (match[2].trim() === '|') {
        // Block scalar: collect every following line indented deeper than
        // the key, blank lines included, then dedent by the first
        // non-blank line's indent.
        const body = []
        let j = i + 1
        let base = null
        while (j < lines.length) {
          const cur = lines[j]
          if (cur.trim() === '') { body.push(''); j++; continue }
          const curIndent = cur.length - cur.trimStart().length
          if (curIndent <= 4) break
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

  if (typeof hook.events === 'string' && /^\[.*\]$/.test(hook.events.trim())) {
    hook.events = hook.events.trim().slice(1, -1).split(',').map(item => item.trim().replace(/^['"]|['"]$/g, '')).filter(item => item !== '')
  }
  if (hook.timeoutMs !== undefined) hook.timeoutMs = Number(hook.timeoutMs)
  return hook
}

async function loadDocExampleHook() {
  const markdown = await readFile(DETAIL_PATH, 'utf8')
  const yamlBlocks = extractYamlBlocks(markdown).filter(block => block.lang === 'yaml')
  assert.ok(yamlBlocks.length > 0, 'DETAIL.md must contain at least one yaml example block')
  for (const block of yamlBlocks) {
    if (block.lines.some(line => /^ {2}- name:\s*forward-event\s*$/.test(line))) {
      const hook = extractHook(block, 'forward-event')
      assert.equal(hook.runtime, 'python')
      assert.equal(hook.timeoutMs, 8000)
      assert.deepEqual(hook.events, ['turn-complete', 'needs-input', 'needs-approval'])
      return hook
    }
  }
  assert.fail('DETAIL.md must document the forward-event python example')
}

// ---------------------------------------------------------------------------
// Running the script exactly like lib/executor.js does: `python -c script`,
// DSH_* event vars in the environment, JSON payload on stdin. The base
// environment is minimal and deterministic: only what a test sets is
// visible to the script.
// ---------------------------------------------------------------------------

const BASE_EVENT_ENV = {
  DSH_EVENT: 'turn-complete',
  DSH_SESSION_ID: 'session-03d544f7abc',
  DSH_SESSION_CWD: '/home/csy/work',
  DSH_TURN: '3',
  DSH_REASON: '',
  DSH_SUMMARY: '',
  DSH_TIME: '',
}

function runScript(script, overrides = {}) {
  const env = { PATH: process.env.PATH ?? '/usr/bin:/bin', ...BASE_EVENT_ENV }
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

test('docs example: the full field set really arrives at the sink', async t => {
  if (!existsSync(PYTHON)) { t.skip(`${PYTHON} not available`); return }
  const hook = await loadDocExampleHook()

  const sink = await startSink()
  try {
    const result = await runScript(hook.script, {
      // The documented default URL points elsewhere; tests must never touch
      // a real endpoint, so the endpoint is redirected to the local sink
      // while every documented default stays at its placeholder value.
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
    // The documented example values, exactly as the docs describe them.
    assert.equal(body.title, 'DSH · turn complete')
    assert.equal(body.content, '已完成重构')
    // subText is a compact JSON protocol object (v=1). Parse the bytes the
    // sink ACTUALLY received and check every field against the inputs;
    // empty DSH_REASON / DSH_TIME must not appear as keys.
    assert.equal(typeof body.subText, 'string', 'subText must always be sent as a string')
    assert.equal(
      body.subText,
      '{"v":1,"event":"turn-complete","session":"session-03d544f7abc","turn":3,"cwd":"/home/csy/work"}',
      'subText must be compact JSON (separators without spaces), field order v/event/session/turn/cwd',
    )
    const meta = JSON.parse(body.subText)
    assert.equal(meta.v, 1)
    assert.equal(meta.event, 'turn-complete')
    assert.equal(meta.session, 'session-03d544f7abc', 'session carries the raw DSH_SESSION_ID')
    assert.equal(meta.turn, 3, 'a purely numeric turn becomes an int')
    assert.equal(meta.cwd, '/home/csy/work')
    assert.equal('reason' in meta, false, 'empty DSH_REASON must be omitted')
    assert.equal('time' in meta, false, 'empty DSH_TIME must be omitted')
    assert.equal(body.targetPackage, 'com.example.app')
    assert.equal(body.launchPackage, 'com.example.app', 'launchPackage defaults to targetPackage')
    assert.equal(body.channelId, 'dsh_events')
    assert.equal(body.channelName, 'DSH events')
    assert.equal(body.importance, 3, 'turn-complete default importance is 3')
    assert.equal(body.source, 'dsh-event-hooks')
    // clickUrl must be ABSENT unless DSH_NOTIFY_CLICK_URL is set.
    assert.equal('clickUrl' in body, false, 'clickUrl must not appear by default')
    assert.deepEqual(
      Object.keys(body).sort(),
      ['channelId', 'channelName', 'content', 'importance', 'launchPackage', 'source', 'subText', 'targetPackage', 'title'].sort(),
      'the field set must match the documented contract exactly',
    )
  } finally {
    await stopSink(sink)
  }
})

test('docs example: needs-input importance, title mapping and the subText protocol', async t => {
  if (!existsSync(PYTHON)) { t.skip(`${PYTHON} not available`); return }
  const hook = await loadDocExampleHook()

  const sink = await startSink()
  try {
    const url = `http://127.0.0.1:${sink.port}/send`

    // needs-input keeps the question text as content and raises importance;
    // its subText is still the JSON protocol object built from the inputs.
    let result = await runScript(hook.script, {
      DSH_NOTIFY_URL: url,
      DSH_EVENT: 'needs-input',
      DSH_SUMMARY: '选择哪个方案？',
    })
    assert.equal(result.code, 0)
    let body = JSON.parse(sink.received.at(-1).body)
    assert.equal(body.title, 'DSH · needs input')
    assert.equal(body.content, '选择哪个方案？')
    assert.equal(body.importance, 4, 'needs-input default importance is 4')
    let meta = JSON.parse(body.subText)
    assert.equal(meta.v, 1)
    assert.equal(meta.event, 'needs-input')
    assert.equal(meta.session, 'session-03d544f7abc')
    assert.equal(meta.turn, 3)
    assert.equal(meta.cwd, '/home/csy/work')
    assert.equal('reason' in meta, false)
    assert.equal('time' in meta, false)

    // An event outside the short-name map passes its raw name through, and
    // with session/turn/cwd all empty subText is STILL sent — it carries
    // exactly v and event, and every empty field is omitted (no empty
    // strings, no placeholder keys).
    result = await runScript(hook.script, {
      DSH_NOTIFY_URL: url,
      DSH_EVENT: 'turn-error',
      DSH_SUMMARY: '',
      DSH_SESSION_ID: '',
      DSH_TURN: '',
      DSH_SESSION_CWD: '',
      DSH_REASON: '',
      DSH_TIME: '',
    })
    assert.equal(result.code, 0)
    body = JSON.parse(sink.received.at(-1).body)
    assert.equal(body.title, 'DSH · turn-error')
    assert.equal(body.subText, '{"v":1,"event":"turn-error"}', 'subText is always sent, minimal form carries only v/event')
    meta = JSON.parse(body.subText)
    assert.deepEqual(meta, { v: 1, event: 'turn-error' }, 'no empty-valued key may appear in subText')
    assert.equal(body.content, 'turn-error', 'content falls back to the event name')

    // A non-numeric turn stays a string; reason/time appear exactly when
    // their DSH_* variables are non-empty.
    result = await runScript(hook.script, {
      DSH_NOTIFY_URL: url,
      DSH_EVENT: 'turn-blocked',
      DSH_SUMMARY: '',
      DSH_SESSION_ID: '',
      DSH_TURN: 'abc',
      DSH_SESSION_CWD: '',
      DSH_REASON: 'forked',
      DSH_TIME: '2026-12-15T00:20:00+08:00',
    })
    assert.equal(result.code, 0)
    body = JSON.parse(sink.received.at(-1).body)
    meta = JSON.parse(body.subText)
    assert.equal(meta.v, 1)
    assert.equal(meta.event, 'turn-blocked')
    assert.equal(meta.turn, 'abc', 'a non-numeric turn stays a string')
    assert.equal(meta.reason, 'forked')
    assert.equal(meta.time, '2026-12-15T00:20:00+08:00')
    assert.equal('session' in meta, false, 'empty session must be omitted')
    assert.equal('cwd' in meta, false, 'empty cwd must be omitted')
  } finally {
    await stopSink(sink)
  }
})

test('docs example: a non-ASCII numeric turn stays a string and the hook still delivers', async t => {
  if (!existsSync(PYTHON)) { t.skip(`${PYTHON} not available`); return }
  const hook = await loadDocExampleHook()

  // '²'.isdigit() is True in Python, but int('²') raises ValueError — a
  // script that converts on isdigit() alone would crash mid-build, skip the
  // POST entirely and log a failure. The documented script must guard with
  // isascii() too, keep the raw string, and still deliver with exit 0.
  const sink = await startSink()
  try {
    const result = await runScript(hook.script, {
      DSH_NOTIFY_URL: `http://127.0.0.1:${sink.port}/send`,
      DSH_EVENT: 'turn-complete',
      DSH_SUMMARY: '',
      DSH_SESSION_ID: '',
      DSH_TURN: '²',
      DSH_SESSION_CWD: '',
      DSH_REASON: '',
      DSH_TIME: '',
    })
    assert.equal(result.code, 0, `hook must exit 0, stderr: ${result.stderr}`)
    assert.equal(result.stderr, '', 'a successful delivery must not write to stderr')
    assert.equal(sink.received.length, 1, 'exactly one POST must arrive (no crash, no skipped delivery)')

    const body = JSON.parse(sink.received.at(-1).body)
    assert.equal(typeof body.subText, 'string')
    const meta = JSON.parse(body.subText)
    assert.equal(meta.v, 1)
    assert.equal(meta.event, 'turn-complete')
    assert.equal(meta.turn, '²', 'a non-ASCII digit string must stay the raw string, never int()')
    assert.equal('session' in meta, false)
    assert.equal('cwd' in meta, false)
  } finally {
    await stopSink(sink)
  }
})

test('docs example: environment overrides and DSH_NOTIFY_CLICK_URL', async t => {
  if (!existsSync(PYTHON)) { t.skip(`${PYTHON} not available`); return }
  const hook = await loadDocExampleHook()

  const sink = await startSink()
  try {
    const result = await runScript(hook.script, {
      DSH_NOTIFY_URL: `http://127.0.0.1:${sink.port}/relay`,
      DSH_NOTIFY_TARGET_PACKAGE: 'com.example.other',
      DSH_NOTIFY_LAUNCH_PACKAGE: 'com.example.launch',
      DSH_NOTIFY_CHANNEL_ID: 'ch1',
      DSH_NOTIFY_CHANNEL_NAME: 'Ch One',
      DSH_NOTIFY_IMPORTANCE: '1',
      DSH_NOTIFY_SOURCE: 'ci-run',
      DSH_NOTIFY_CLICK_URL: 'https://example.com/q',
    })
    assert.equal(result.code, 0, `hook must exit 0, stderr: ${result.stderr}`)
    assert.equal(sink.received.length, 1)
    assert.equal(sink.received[0].url, '/relay', 'the overridden URL must be used')

    const body = JSON.parse(sink.received[0].body)
    assert.equal(body.targetPackage, 'com.example.other')
    assert.equal(body.launchPackage, 'com.example.launch')
    assert.equal(body.channelId, 'ch1')
    assert.equal(body.channelName, 'Ch One')
    assert.equal(body.importance, 1)
    assert.equal(body.source, 'ci-run')
    assert.equal(body.clickUrl, 'https://example.com/q', 'clickUrl appears exactly when set')

    // An invalid importance falls back to the event default, not to a
    // nonsense value.
    const result2 = await runScript(hook.script, {
      DSH_NOTIFY_URL: `http://127.0.0.1:${sink.port}/send`,
      DSH_NOTIFY_IMPORTANCE: 'abc',
    })
    assert.equal(result2.code, 0)
    const body2 = JSON.parse(sink.received.at(-1).body)
    assert.equal(body2.importance, 3, 'invalid importance must fall back to the turn-complete default')

    const result3 = await runScript(hook.script, {
      DSH_NOTIFY_URL: `http://127.0.0.1:${sink.port}/send`,
      DSH_NOTIFY_IMPORTANCE: '9',
    })
    assert.equal(result3.code, 0)
    const body3 = JSON.parse(sink.received.at(-1).body)
    assert.equal(body3.importance, 3, 'out-of-range importance must fall back to the default')
  } finally {
    await stopSink(sink)
  }
})

test('docs example: unreachable sink still exits 0 with one stderr reason', async t => {
  if (!existsSync(PYTHON)) { t.skip(`${PYTHON} not available`); return }
  const hook = await loadDocExampleHook()

  const port = await deadPort()
  const result = await runScript(hook.script, {
    DSH_NOTIFY_URL: `http://127.0.0.1:${port}/send`,
  })

  assert.equal(result.code, 0, 'a failing hook must never affect DSH: exit stays 0')
  assert.equal(result.stdout, '')
  const lines = result.stderr.split('\n').filter(line => line !== '')
  assert.equal(lines.length, 1, `exactly one short stderr line expected, got: ${JSON.stringify(result.stderr)}`)
  assert.match(lines[0], /^forward-event: /, 'the stderr line must identify the hook')
  assert.ok(result.durationMs < 8000, `must fail fast within the hook timeout (took ${result.durationMs}ms)`)
})

test('docs example: the stderr reason never carries URL credentials', async t => {
  if (!existsSync(PYTHON)) { t.skip(`${PYTHON} not available`); return }
  const hook = await loadDocExampleHook()

  const port = await deadPort()
  const result = await runScript(hook.script, {
    // Userinfo and a query token in the URL must never reach the log line.
    // The space in the path is deliberate: urllib then raises InvalidURL
    // whose message ECHOES the URL fragment (path + query), so the
    // script's redaction really has something to strip. Without it a
    // userinfo URL fails at name resolution ("Name or service not
    // known") and the exception text never carries credentials or query
    // at all — the redaction check below would pass no matter what the
    // script does.
    DSH_NOTIFY_URL: `http://user:secretpass@127.0.0.1:${port}/pa th?token=abc123`,
  })

  assert.equal(result.code, 0, `a failing hook must never affect DSH: exit stays 0, stderr: ${result.stderr}`)
  assert.ok(!result.stderr.includes('secretpass'), `stderr leaked URL userinfo: ${result.stderr}`)
  assert.ok(!result.stderr.includes('abc123'), `stderr leaked a query token: ${result.stderr}`)
  const forwardLines = result.stderr.split('\n').filter(line => line.startsWith('forward-event:'))
  assert.equal(forwardLines.length, 1, `exactly one stderr line must start with 'forward-event:', got: ${JSON.stringify(result.stderr)}`)
})