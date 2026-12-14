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
  assert.equal(config.includeSubagents, false)
  assert.deepEqual(config.hooks, [])
  // 0.2.0 removed the push channel: no push/notify keys remain.
  assert.equal(config.push, undefined)
  assert.equal(config.notify, undefined)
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
  assert.throws(() => normalizeConfig({ interpreters: { python: '' } }), /interpreters\.python/)
  assert.throws(() => normalizeConfig({ interpreters: { shell: '   ' } }), /interpreters\.shell/)
  assert.throws(() => normalizeConfig({ timeoutMs: 0 }), /timeoutMs/)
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
  const result = Config['~standard'].validate({ timeoutMs: 5000 })
  assert.equal(result.issues, undefined, 'a valid config must not report issues')
  assert.ok(result.value && typeof result.value === 'object', 'a valid config must return a value')
  assert.equal(result.value.timeoutMs, 5000)
  assert.equal(result.value.enabled, true, 'defaults must be filled in')
})

test('Config["~standard"].validate reports issues for an invalid config', () => {
  const result = Config['~standard'].validate({ interpreters: { python: '' } })
  assert.equal(result.value, undefined, 'an invalid config must not return a value')
  assert.ok(Array.isArray(result.issues) && result.issues.length >= 1, 'issues must be a non-empty array')
  assert.ok(
    result.issues.some(issue => String(issue.message).includes('interpreters.python')),
    `issue message must mention interpreters.python, got: ${JSON.stringify(result.issues)}`,
  )
})

test('normalizeConfig defaults service.url to the local studio relay', () => {
  const config = normalizeConfig({})
  assert.deepEqual(config.service, { url: 'http://127.0.0.1:18765' })
})

test('normalizeConfig keeps an explicit service.url and rejects bad ones', () => {
  const config = normalizeConfig({ service: { url: 'http://192.168.1.10:18765/' } })
  assert.equal(config.service.url, 'http://192.168.1.10:18765/')
  assert.throws(() => normalizeConfig({ service: { url: 'not a url' } }), /service\.url/)
  assert.throws(() => normalizeConfig({ service: { url: 'ftp://example.com' } }), /service\.url/)
  assert.throws(() => normalizeConfig({ service: { url: '   ' } }), /service\.url/)
  assert.throws(() => normalizeConfig({ service: 'http://example.com' }), /service must be an object/)
})