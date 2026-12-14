import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Browser-half smoke test without jsdom: the client.js factory is executed in
 * a vm against a fake `window.__ModuleLoader__` and a fake client context
 * (slots / locale / effect). The component bodies are never rendered, so no
 * DOM is needed — only the registration surface must hold.
 */

const CLIENT_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'client.js')
const PACKAGE_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json')

/** React double: createElement plus the hooks the factory destructures. */
function fakeReact() {
  const React = {
    Fragment: 'Fragment',
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children }
    },
  }
  for (const hook of ['useState', 'useEffect', 'useCallback', 'useRef', 'useMemo']) {
    React[hook] = () => {
      throw new Error(`hooks must not run during the registration smoke test: ${hook}`)
    }
  }
  return React
}

/** Client context double: records locale registrations and slot entries. */
function fakeClientCtx() {
  const dictionaries = []
  const registrations = []
  const injectedSlots = []
  const cleanups = []
  return {
    dictionaries,
    registrations,
    injectedSlots,
    cleanups,
    locale: {
      register(ns, dicts) {
        dictionaries.push({ ns, dicts })
        return () => {}
      },
      bind(ns) {
        return (key, params) => {
          const entry = dictionaries.find(item => item.ns === ns)
          const template = entry ? (entry.dicts.en[key] ?? key) : key
          return params ? template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match)) : template
        }
      },
    },
    slots: {
      inject(slotName, callback) {
        injectedSlots.push(slotName)
        return callback()
      },
      register(registration, component) {
        registrations.push({ ...registration, component })
        return { dispose() {} }
      },
    },
    effect(fn, label) {
      assert.equal(typeof label, 'string', 'every effect needs a label')
      const dispose = fn()
      cleanups.push(dispose)
      return dispose
    },
  }
}

async function loadClientDefinition() {
  const source = await readFile(CLIENT_PATH, 'utf8')
  let definition = null
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(value) {
          definition = value
        },
      },
    },
  }
  vm.createContext(sandbox)
  vm.runInContext(source, sandbox, { filename: 'client.js' })
  assert.ok(definition, 'client.js must call window.__ModuleLoader__.load')
  return { definition, source }
}

test('client: the factory registers under the package id and needs only react', async () => {
  const { definition } = await loadClientDefinition()
  const pkg = JSON.parse(await readFile(PACKAGE_PATH, 'utf8'))
  assert.equal(definition.id, pkg.name, 'ModuleLoader id must equal the package name')

  const service = definition.factory(name => {
    assert.equal(name, 'react', 'only react may be required from the module table')
    return fakeReact()
  })
  // Spread: the array was created inside the vm realm, and deepStrictEqual
  // compares prototypes across realms.
  assert.deepEqual([...service.inject], ['slots', 'locale'])
  assert.equal(typeof service.apply, 'function')
})

test('client: apply registers the settings section, its icon, dictionaries and styles', async () => {
  const { definition } = await loadClientDefinition()
  const service = definition.factory(() => fakeReact())
  const ctx = fakeClientCtx()
  service.apply(ctx)

  // Dictionaries: one namespace, en + zh with identical key sets.
  assert.equal(ctx.dictionaries.length, 1)
  const { ns, dicts } = ctx.dictionaries[0]
  assert.equal(typeof ns, 'string')
  assert.ok(ns.length > 0)
  assert.deepEqual(Object.keys(dicts).sort(), ['en', 'zh'])
  assert.deepEqual(Object.keys(dicts.en).sort(), Object.keys(dicts.zh).sort(), 'en/zh key parity')
  assert.ok(Object.keys(dicts.en).length >= 40, 'the panel needs a full dictionary')
  // The plugin is a pure hook engine: no dictionary key may reference the
  // old built-in machinery (phone / service / notification wording).
  const banned = /phone|service|notif|delivered|latency|online|offline/i
  for (const key of Object.keys(dicts.en)) {
    assert.ok(!banned.test(key), `dictionary key "${key}" must not reference removed machinery`)
  }
  // The code-first requirements need these keys in both languages.
  for (const key of ['viewFullCode', 'collapseCode', 'eventCodeMapHeading', 'noHookForEvent', 'listening', 'configHeading']) {
    assert.equal(typeof dicts.en[key], 'string', `missing en key ${key}`)
    assert.equal(typeof dicts.zh[key], 'string', `missing zh key ${key}`)
  }
  for (const event of [
    'turn-complete', 'turn-error', 'turn-aborted', 'turn-max-tokens',
    'turn-blocked', 'needs-input', 'needs-approval',
  ]) {
    assert.equal(typeof dicts.en[`ev.${event}`], 'string', `missing description for ${event}`)
    assert.equal(typeof dicts.zh[`ev.${event}`], 'string', `missing zh description for ${event}`)
  }

  // Slots: both registrations target the settings surface under one id.
  assert.deepEqual(ctx.injectedSlots.sort(), ['settings.section', 'settings.section.icon'])
  const section = ctx.registrations.find(item => item.name === 'settings.section')
  const icon = ctx.registrations.find(item => item.name === 'settings.section.icon')
  assert.ok(section, 'settings.section must be registered')
  assert.ok(icon, 'settings.section.icon must be registered')
  assert.equal(section.id, 'event-hooks')
  assert.equal(icon.id, 'event-hooks')
  assert.equal(section.order, 20)
  assert.equal(section.locale, ns)
  assert.equal(icon.locale, ns)
  assert.equal(typeof section.component, 'function', 'the section component must exist')
  assert.equal(typeof icon.component, 'function', 'the section icon must exist')
  assert.equal(section.label(), dicts.en.nav, 'the nav label resolves through the bound translate')

  // Styles: injected once through an effect; the vm has no document, so the
  // effect must degrade to a no-op instead of throwing.
  assert.equal(ctx.cleanups.length, 2, 'dictionaries + styles effects')
})

test('client: the source is a ModuleLoader factory — no ESM imports, no JSX', async () => {
  const { source } = await loadClientDefinition()
  assert.equal(/^\s*(import|export)\s/m.test(source), false, 'client.js must not contain ESM import/export statements')
  assert.equal(source.includes('window.__ModuleLoader__.load'), true)
  assert.equal(/<\/[A-Za-z]/.test(source), false, 'no JSX closing tags')
  assert.equal(/=>\s*<[A-Za-z]/.test(source), false, 'no JSX in arrow bodies')
})

test('package: the client half is exported and declared for the web platform', async () => {
  const pkg = JSON.parse(await readFile(PACKAGE_PATH, 'utf8'))
  assert.equal(pkg.exports['./client'], './client.js')
  assert.ok(pkg.files.includes('client.js'))
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.equal(pkg.dsh.client.immediately, true)
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-settings'))
})

test('locale: bundle dictionaries stay parseable with meta intact', async () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'locale')
  for (const locale of ['en', 'zh']) {
    const dict = JSON.parse(await readFile(join(dir, `${locale}.json`), 'utf8'))
    assert.equal(typeof dict.meta.title, 'string')
    assert.equal(typeof dict.meta.description, 'string')
  }
})