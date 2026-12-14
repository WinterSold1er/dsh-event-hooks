import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizeConfig } from '../lib/config.js'

/**
 * cordis.patch.yml compatibility test.
 *
 * The test suite stays dependency-free (no YAML package), so instead of a
 * general parser it extracts the shipped `forward-events` hook with a
 * targeted line walk over the known patch shape, then runs the extracted
 * structure through the real `normalizeConfig` — the same function the
 * loader calls at startup. If the patch ever drifts away from the shape
 * the loader accepts, this test fails loudly. (A full YAML parse of the
 * file is verified separately with a real YAML parser at release time.)
 */

const PATCH_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'cordis.patch.yml')

/**
 * Extract the first hook entry under `hooks:` from the patch.
 * Handles: flow lists (`[a, b]`), scalars, and one `script: |` block.
 * @param {string} patch
 * @returns {Record<string, unknown>}
 */
function extractFirstHook(patch) {
  const lines = patch.split('\n')
  const hooksIndex = lines.findIndex(line => /^ {8}hooks:\s*$/.test(line))
  assert.notEqual(hooksIndex, -1, 'patch must declare a hooks: list at config level')
  assert.equal(
    /^ {8}hooks: \[\]\s*$/m.test(patch),
    false,
    'the shipped patch must not leave an empty hooks: [] behind',
  )

  // Entry start: the first `- name:` at hooks-item indent (10 spaces).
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

  // Key indent inside the entry is 12 spaces; a block scalar's content
  // sits deeper than its key line.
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
          if (curIndent <= 12) break
          if (base === null) base = curIndent
          body.push(cur.slice(Math.min(curIndent, base)))
          j++
        }
        // Drop trailing blank lines the block scalar would not keep.
        while (body.length > 0 && body[body.length - 1] === '') body.pop()
        hook[currentKey] = body.join('\n')
        i = j
        continue
      }
    }
    i++
  }

  // Flow lists: `[a, b, c]` → array of strings.
  for (const [key, value] of Object.entries(hook)) {
    if (typeof value === 'string' && /^\[.*\]$/.test(value.trim())) {
      hook[key] = value.trim().slice(1, -1).split(',').map(item => item.trim().replace(/^['"]|['"]$/g, '')).filter(item => item !== '')
    }
  }
  if (hook.timeoutMs !== undefined) hook.timeoutMs = Number(hook.timeoutMs)
  return hook
}

test('patch: the shipped forward-events hook normalizes cleanly', () => {
  return readFile(PATCH_PATH, 'utf8').then(patch => {
    const raw = extractFirstHook(patch)
    assert.equal(raw.name, 'forward-events')
    assert.deepEqual(raw.events, ['turn-complete', 'needs-input', 'needs-approval'])
    assert.equal(raw.runtime, 'python')
    assert.equal(raw.timeoutMs, 8000)
    assert.equal(raw.enabled, undefined, 'enabled is not set: normalizeConfig must default it to true')

    const normalized = normalizeConfig({
      enabled: true,
      interpreters: { python: '/usr/bin/python3', shell: '/bin/bash' },
      hooks: [raw],
    })
    assert.equal(normalized.hooks.length, 1)
    const hook = normalized.hooks[0]
    assert.equal(hook.name, 'forward-events')
    assert.equal(hook.enabled, true, 'the hook must be enabled by default')
    assert.deepEqual(hook.events, ['turn-complete', 'needs-input', 'needs-approval'])
    assert.equal(hook.runtime, 'python')
    assert.equal(hook.timeoutMs, 8000)

    // Delivery contract: zero-dependency python, POSTs the
    // {title, content, targetPackage, source} envelope to the user's own
    // local service, short socket timeout, and every failure swallowed with
    // exit 0 so a dead endpoint never touches DSH.
    const script = hook.script
    assert.match(script, /import urllib\.request/)
    assert.match(script, /http:\/\/127\.0\.0\.1:18765\/send/)
    assert.match(script, /timeout=3/)
    assert.match(script, /sys\.exit\(0\)/)
    assert.match(script, /except Exception/)
    for (const env of ['DSH_EVENT', 'DSH_SUMMARY', 'DSH_SESSION_CWD', 'DSH_TURN']) {
      assert.match(script, new RegExp(env), `script must read ${env}`)
    }
    assert.match(script, /'DSH · ' \+/, 'title must carry the DSH · prefix')
    // The normalized hook's script must build the full envelope the docs
    // advertise: {title, content, targetPackage, source}.
    for (const field of ['title', 'content', 'targetPackage', 'source']) {
      assert.match(script, new RegExp(`'${field}':`), `POST body must carry '${field}'`)
    }
  })
})

test('patch: the plugin never claims the target service is its own', async () => {
  const patch = await readFile(PATCH_PATH, 'utf8')
  // The patch comments must state that the forwarded-to service is the
  // user's own; the plugin does not provide or start it.
  assert.match(patch, /YOUR configured code|your own/i)
  assert.match(patch, /does not provide, start, or know about that service/i)
})