import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeConfig } from '../lib/config.js'
import { Config } from '../index.js'

test('normalizeConfig fills defaults', () => {
  const config = normalizeConfig({})
  assert.equal(config.enabled, true)
  assert.equal(config.interpreters.python, 'python3')
  assert.equal(config.interpreters.shell, '/bin/bash')
  assert.equal(config.timeoutMs, 20_000)
  assert.deepEqual(config.notify.events, ['turn-complete', 'needs-input', 'needs-approval'])
  assert.equal(config.push.port, 18_765)
  assert.equal(config.push.path, '/ws')
  assert.deepEqual(config.hooks, [])
})

test('normalizeConfig keeps explicit interpreters and environment', () => {
  const config = normalizeConfig({
    interpreters: { python: '/opt/venv/bin/python', shell: '/bin/zsh' },
    environment: { PATH: '/usr/bin', FLAG: '1' },
    hooks: [{
      name: 'x',
      runtime: 'python',
      script: 'print(1)',
      env: { CUSTOM: 'yes' },
      timeoutMs: 500,
    }],
  })
  assert.equal(config.interpreters.python, '/opt/venv/bin/python')
  assert.equal(config.interpreters.shell, '/bin/zsh')
  assert.equal(config.environment.FLAG, '1')
  assert.equal(config.hooks[0].env.CUSTOM, 'yes')
  assert.equal(config.hooks[0].timeoutMs, 500)
  assert.deepEqual(config.hooks[0].events, ['turn-complete'])
})

test('normalizeConfig rejects invalid values loudly', () => {
  assert.throws(() => normalizeConfig({ push: { port: 70_000 } }), /push\.port/)
  assert.throws(() => normalizeConfig({ push: { path: 'ws' } }), /push\.path/)
  assert.throws(() => normalizeConfig({ interpreters: { python: '' } }), /interpreters\.python/)
  assert.throws(
    () => normalizeConfig({ hooks: [{ name: 'x', runtime: 'ruby', script: 'x' }] }),
    /runtime/,
  )
  assert.throws(
    () => normalizeConfig({ hooks: [{ name: 'x', events: ['nope'], script: 'x' }] }),
    /unknown event/,
  )
  assert.throws(
    () => normalizeConfig({ hooks: [{ name: 'x' }] }),
    /script or a file/,
  )
  assert.throws(
    () => normalizeConfig({ hooks: [{ name: 'x', script: 'a', file: 'b.sh' }] }),
    /choose one/,
  )
})

test('Config["~standard"].validate returns the normalized value for a valid config', () => {
  const result = Config['~standard'].validate({ push: { port: 19_000 } })
  assert.equal(result.issues, undefined, 'a valid config must not report issues')
  assert.ok(result.value && typeof result.value === 'object', 'a valid config must return a value')
  assert.equal(result.value.push.port, 19_000)
  assert.equal(result.value.enabled, true, 'defaults must be filled in')
  assert.deepEqual(result.value.notify.events, ['turn-complete', 'needs-input', 'needs-approval'])
})

test('Config["~standard"].validate reports issues for an invalid config', () => {
  const result = Config['~standard'].validate({ push: { port: 99_999 } })
  assert.equal(result.value, undefined, 'an invalid config must not return a value')
  assert.ok(Array.isArray(result.issues) && result.issues.length >= 1, 'issues must be a non-empty array')
  assert.ok(
    result.issues.some(issue => String(issue.message).includes('push.port')),
    `issue message must mention push.port, got: ${JSON.stringify(result.issues)}`,
  )
})
