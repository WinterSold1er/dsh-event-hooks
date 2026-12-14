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
 * general parser the targeted walk below extracts EVERY config key of the
 * inserted row — scalars with their real YAML types, the `interpreters`
 * sub-map, and the `hooks` flow list parsed into a real array — and feeds
 * the extracted object through the real `normalizeConfig`, the same
 * function the loader calls at startup. Unknown keys are kept too, so a
 * value the real validator rejects (e.g. a non-numeric `timeoutMs`) turns
 * this test red: the assertions are driven by the repository file itself,
 * not by a hardcoded copy of it. The repository must ship an EMPTY
 * `hooks:` list: no hook that makes network requests (or carries
 * machine-specific values) belongs in this repo; those live in the user's
 * local profile layer.
 */

const PATCH_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'cordis.patch.yml')

/**
 * Parse one YAML scalar the way the patch file writes it: booleans,
 * integers and floats become real JS values; double/single-quoted strings
 * lose their quotes; anything else stays a bare string.
 * @param {string} raw
 * @returns {string | number | boolean | null}
 */
function parseScalar(raw) {
  const value = raw.trim()
  if (value === 'true') return true
  if (value === 'false') return false
  if (value === 'null' || value === '~') return null
  if (/^[+-]?\d+$/.test(value)) return Number(value)
  if (/^[+-]?\d*\.\d+$/.test(value)) return Number(value)
  const double = value.match(/^"((?:[^"\\]|\\.)*)"$/)
  if (double) return double[1].replace(/\\(.)/g, '$1')
  const single = value.match(/^'((?:[^']|'')*)'$/)
  if (single) return single[1].replace(/''/g, "'")
  return value
}

/**
 * Parse a flow-style list (`[]` or `[a, b, c]`) into a real array.
 * @param {string} raw
 * @returns {Array<string | number | boolean | null>}
 */
function parseFlowList(raw) {
  const inner = raw.trim().slice(1, -1).trim()
  if (inner === '') return []
  return inner.split(',').map(item => parseScalar(item))
}

/**
 * Extract the `config:` block of the inserted row with a targeted line
 * walk. The patch is a top-level list: `- insert:` at column 0, the row
 * keys at 6-space indent, `config:` keys at 8, `interpreters` sub-keys
 * at 10. Every key at indent 8 is kept — unknown keys included — so the
 * real `normalizeConfig` sees exactly what the repository ships.
 * @param {string} patch
 * @returns {Record<string, unknown>}
 */
function extractPluginConfig(patch) {
  const lines = patch.split('\n')
  const configIndex = lines.findIndex(line => /^ {6}config:\s*$/.test(line))
  assert.notEqual(configIndex, -1, 'patch must contain a config: block for the inserted row')

  const config = {}
  let currentKey = null
  for (let i = configIndex + 1; i < lines.length; i++) {
    const line = lines[i]
    if (line.trim() === '' || /^\s*#/.test(line)) continue
    const indent = line.length - line.trimStart().length
    if (indent < 6) break // left the inserted row
    const match = line.match(/^ {8}(\w+):\s*(.*)$/)
    if (match) {
      currentKey = match[1]
      const raw = match[2].trim()
      if (raw === '') {
        // Block-style value: `interpreters:` with sub-keys below is
        // upgraded in the branch below; a block-style `hooks:` would stay
        // '' here and the real normalizeConfig would reject it loudly
        // (the repository ships the explicit flow form `hooks: []`).
        config[currentKey] = ''
      } else if (raw.startsWith('[')) {
        config[currentKey] = parseFlowList(raw)
      } else {
        config[currentKey] = parseScalar(raw)
      }
    } else if (currentKey === 'interpreters') {
      const sub = line.match(/^ {10}(\w+):\s*(.*)$/)
      if (sub) {
        config.interpreters = config.interpreters || {}
        config.interpreters[sub[1]] = parseScalar(sub[2])
      }
    }
  }
  return config
}

test('patch: the shipped config loads through normalizeConfig with an empty hooks list', () => {
  return readFile(PATCH_PATH, 'utf8').then(patch => {
    // The walk must see the real shipped values with their real types.
    const config = extractPluginConfig(patch)
    assert.equal(config.enabled, true, 'enabled must ship as true')
    assert.deepEqual(config.interpreters, { python: '/usr/bin/python3', shell: '/bin/bash' })
    assert.deepEqual(config.hooks, [], 'hooks must ship as an empty list, parsed to []')

    // Real loader path: feed the EXTRACTED config — not a hardcoded copy —
    // into the real normalizeConfig and require the normalized result to
    // agree with the extracted one.
    const normalized = normalizeConfig(config)
    assert.equal(normalized.enabled, config.enabled, 'normalized enabled must match the extracted value')
    assert.deepEqual(normalized.interpreters, config.interpreters, 'normalized interpreters must match the extracted ones')
    assert.deepEqual(normalized.hooks, config.hooks, 'normalized hooks must match the extracted list')
    assert.deepEqual(normalized.hooks, [], 'the shipped hooks list must stay empty after normalization')
  })
})

test('patch: placeholder-only guidance — no machine-specific values, points at the profile layer', async () => {
  const patch = await readFile(PATCH_PATH, 'utf8')
  // Loader patch files are top-level arrays of entries.
  assert.match(patch, /^- insert:\s*$/m, 'the patch must be a top-level list starting with - insert:')
  // The empty shipped list must be explicit in the file body, not just
  // inferred by the walk above.
  assert.match(patch, /^ {8}hooks: \[\]\s*$/m)
  // Generic guidance with placeholder endpoint/package only.
  assert.match(patch, /com\.example\.app/, 'the example must use the placeholder package')
  assert.match(patch, /http:\/\/127\.0\.0\.1:8080\/send/, 'the example must use the placeholder endpoint')
  // Machine-specific values must never appear in the repository patch.
  // (The patterns are written split so this guard test itself does not
  // reintroduce the literal machine-specific strings into the repo.)
  assert.doesNotMatch(patch, /dsh[port]al/)
  assert.doesNotMatch(patch, /187[6]5/)
  // The comments must say whose code hooks are and where machine-specific
  // setups belong (the local profile layer).
  assert.match(patch, /YOUR configured code|your own/i)
  assert.match(patch, /does not provide, start, or know about/)
  assert.match(patch, /profile layer/, 'the patch must point at the local profile layer')
})