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

test('client: configuration examples live in an on-demand dialog, not the home page', async () => {
  const { definition, source } = await loadClientDefinition()
  // The home page must not render a Configuration section anymore: the
  // examples moved into a dialog opened from the Hooks heading.
  assert.equal(source.includes('ConfigurationSection'), false, 'no inline Configuration section may remain')
  // The dialog is a real modal: labelled title, aria-modal, and the two
  // copyable examples still live in the dictionary.
  assert.match(source, /role: 'dialog'/)
  assert.match(source, /'aria-modal': 'true'/)
  assert.match(source, /'aria-labelledby': 'eh-config-help-title'/)
  // Focus behaviour: Esc closes the dialog (captured before the host
  // settings dialog underneath sees the same keypress), Tab is trapped
  // inside, and closing restores focus to the trigger button.
  assert.match(source, /event\.key === 'Escape'/)
  assert.match(source, /event\.key !== 'Tab'/)
  assert.match(source, /addEventListener\('keydown', onKeyDown, true\)/)
  assert.match(source, /trigger\.focus\(\)/)

  const service = definition.factory(() => fakeReact())
  const ctx = fakeClientCtx()
  service.apply(ctx)
  const dicts = ctx.dictionaries[0].dicts
  for (const key of ['configHelpTrigger', 'close']) {
    assert.equal(typeof dicts.en[key], 'string', `missing en key ${key}`)
    assert.equal(typeof dicts.zh[key], 'string', `missing zh key ${key}`)
  }
  // Empty-state copy points at the dialog trigger instead of inline code.
  assert.match(dicts.en.hooksEmpty, /How to configure/)
  assert.match(dicts.zh.hooksEmpty, /配置说明/)
  assert.match(dicts.en.recentEmptyNoHooks, /How to configure/)
  assert.match(dicts.zh.recentEmptyNoHooks, /配置说明/)
  for (const key of ['exampleForwardHeading', 'exampleForwardCode', 'exampleLogHeading', 'exampleLogCode']) {
    assert.equal(typeof dicts.en[key], 'string', `dialog example en key ${key}`)
    assert.equal(typeof dicts.zh[key], 'string', `dialog example zh key ${key}`)
  }
})

test('client: the source is a ModuleLoader factory — no ESM imports, no JSX', async () => {
  const { source } = await loadClientDefinition()
  assert.equal(/^\s*(import|export)\s/m.test(source), false, 'client.js must not contain ESM import/export statements')
  assert.equal(source.includes('window.__ModuleLoader__.load'), true)
  assert.equal(/<\/[A-Za-z]/.test(source), false, 'no JSX closing tags')
  assert.equal(/=>\s*<[A-Za-z]/.test(source), false, 'no JSX in arrow bodies')
})

test('client: copy feedback, success-rate caption and primary run-test hover are wired', async () => {
  const { definition, source } = await loadClientDefinition()
  // Dictionary presence for the feedback/caption keys (the parity test above
  // already guarantees en/zh key-set equality).
  const service = definition.factory(() => fakeReact())
  const ctx = fakeClientCtx()
  service.apply(ctx)
  const dicts = ctx.dictionaries[0].dicts
  for (const key of ['copyFailed', 'copiedAnnounce', 'copyFailedAnnounce', 'noRunsYet']) {
    assert.equal(typeof dicts.en[key], 'string', `missing en key ${key}`)
    assert.equal(typeof dicts.zh[key], 'string', `missing zh key ${key}`)
  }
  // Copy button: the visible label is the accessible name, a polite live
  // region announces the outcome, and a total clipboard failure degrades to
  // a visible failure label instead of silence.
  assert.match(source, /setFeedback\(ok \? 'copied' : 'failed'\)/, 'copy outcome drives the feedback state')
  assert.match(source, /className: 'eh-live', role: 'status', 'aria-live': 'polite'/, 'copy feedback needs a polite live region')
  assert.match(source, /t\('copyFailed'\)/, 'copy failure must render a visible failure label')
  assert.match(source, /clearTimeout\(timer\.current\)/, 'the pending feedback timer must be cancellable')
  // Success-rate readout: the em dash never stands alone — a caption explains it.
  assert.match(source, /readout\('success', values\.success, t\('successStat'\), !placeholder && pct === null \? t\('noRunsYet'\) : null\)/)
  // Run test is the panel's one primary action, and its hover goes beyond a
  // color swap: a token-step fill + 1px lift + ring outline, all in motion.
  assert.match(source, /className: 'eh-btn primary', onClick: run/, 'run-test must be the primary button')
  assert.match(
    source,
    /\.eh-btn\.primary:hover:not\(:disabled\) \{[^}]*background: var\(--dsw-alias-button-primary-hover\)[^}]*transform: translateY\(-1px\)[^}]*box-shadow/,
    'primary hover needs token-step fill + 1px lift + ring outline',
  )
})

test('client: verdict rows carry state by a colour carrier, not low-contrast text', async () => {
  const { source } = await loadClientDefinition()
  // The verdict WORD must read at label-primary ink (the state tokens are
  // only ~2.3:1 green on white in light): the colour lives in a ::before
  // dot carrier, one per verdict tone.
  assert.match(
    source,
    /\.eh-result \.eh-verdict \{[^}]*color: var\(--dsw-alias-label-primary\)/,
    'verdict text must be label-primary, never a state token',
  )
  assert.match(
    source,
    /\.eh-result \.eh-verdict::before \{[^}]*background: var\(--dsw-alias-state-success-primary\)/,
    'success carrier dot must use the success state token',
  )
  assert.match(source, /\.eh-result \.eh-verdict\.fail::before \{[^}]*background: var\(--dsw-alias-state-error-primary\)/, 'fail carrier dot must use the error state token')
  assert.match(source, /\.eh-result \.eh-verdict\.warn::before \{[^}]*background: var\(--dsw-alias-state-warn-primary\)/, 'timeout carrier dot must use the warn state token')
  // No verdict text may keep a state-token colour rule.
  assert.doesNotMatch(source, /\.eh-verdict\.(ok|fail|warn) \{ color:/, 'verdict text rules must not colour text with state tokens')
  // The EXECUTOR node verdict follows the same discipline: secondary-ink
  // text + colour dot, never state-token text.
  assert.match(source, /\.eh-sig-dot-ok \{ fill: var\(--dsw-alias-state-success-primary\)/)
  assert.match(source, /\.eh-sig-dot-fail \{ fill: var\(--dsw-alias-state-error-primary\)/)
  assert.doesNotMatch(source, /\.eh-sig-(ok|fail) \{ fill:/, 'executor verdict text must not use state-token fills')
})

test('client: unconfigured labels sit on opaque backgrounds for deterministic contrast', async () => {
  const { source } = await loadClientDefinition()
  // The 未配置 label keeps label-secondary ink on an OPAQUE layer-2 fill
  // (deterministic background → axe-verifiable ≥4.5:1 in both themes).
  assert.match(
    source,
    /\.eh-map-none \{[^}]*background: var\(--dsw-alias-bg-layer-2\)[^}]*white-space: nowrap/,
    'unconfigured label needs an opaque background and a single unwrapped line',
  )
  assert.match(source, /\.eh-map-none \{[^}]*color: var\(--dsw-alias-label-secondary\)/)
  // The cold chip keeps the dashed hairline but never a transparent fill.
  assert.doesNotMatch(source, /\.eh-chip\.cold \{[^}]*background: transparent/, 'cold chip must not paint a transparent background')
})

test('client: signal-map SVG paints the layer-1 background so axe can resolve text contrast', async () => {
  const { source } = await loadClientDefinition()
  // axe-core cannot resolve a background for SVG <text> unless the SVG
  // itself carries one; the map fills with layer-1 (visually identical to
  // the section surface) so every map label becomes contrast-verifiable.
  assert.match(
    source,
    /\.eh-signal-scroll svg \{[^}]*background: var\(--dsw-alias-bg-layer-1\)/,
    'signal-map svg must paint layer-1 for axe-resolvable text contrast',
  )
})

test('client: the panel mounts with focus management and a skip link as first focusable element', async () => {
  const { source } = await loadClientDefinition()
  // Focus lands on the panel title one frame after mount (the panel only
  // mounts when its tab is selected, and the host keeps focus on its own
  // nav cell otherwise — the first Tab stop would leave the panel).
  assert.match(source, /const titleRef = useRef\(null\)/)
  assert.match(source, /frame = requestAnimationFrame\(focusTitle\)/)
  assert.match(
    source,
    /h\('h2', \{ id: 'eh-panel-title', className: 'eh-title', tabIndex: -1, ref: titleRef \}/,
    'panel title must be the programmatic focus target with tabIndex=-1',
  )
  // The programmatic landing spot shows no focus ring.
  assert.match(source, /\.eh-title:focus \{ outline: none; \}/)
  // Skip link: first focusable element, visually hidden until focused,
  // jumping to the main content container without touching the SPA hash.
  assert.match(
    source,
    /h\('a', \{ className: 'eh-skip', href: '#eh-main', onClick: skipToMain \}, t\('skipToMain'\)\)/,
    'the skip link must be the first focusable element after the head',
  )
  assert.match(source, /event\.preventDefault\(\)/, 'skip-link activation must not write the SPA hash')
  assert.match(source, /target\.focus\(\{ preventScroll: true \}\)/)
  assert.match(source, /\.eh-skip:focus \{[^}]*clip: auto/, 'the skip link must become visible when focused')
  assert.match(
    source,
    /h\(\s*'div',\s*\{ id: 'eh-main', className: 'eh-main', tabIndex: -1 \}/,
    'the skip link must target a focusable main-content container',
  )
  // New locale keys exist in both dictionaries.
  const { definition } = await loadClientDefinition()
  const service = definition.factory(() => fakeReact())
  const ctx = fakeClientCtx()
  service.apply(ctx)
  const dicts = ctx.dictionaries[0].dicts
  for (const key of ['skipToMain', 'eventsCoverLabel', 'unwired', 'unwiredRowTitle']) {
    assert.equal(typeof dicts.en[key], 'string', `missing en key ${key}`)
    assert.equal(typeof dicts.zh[key], 'string', `missing zh key ${key}`)
  }
})

test('client: the signal map folds unconfigured events into one +n unwired row', async () => {
  const { source } = await loadClientDefinition()
  // Only configured events get their own tick/row; every remaining event
  // collapses into ONE dashed summary row instead of a dead wire each.
  assert.match(source, /EVENT_NAMES\.filter\(event => events\.has\(event\)\)/, 'configured events must be derived from the event set')
  assert.match(source, /EVENT_NAMES\.filter\(event => !events\.has\(event\)\)/, 'unwired events must be derived for the folded row')
  assert.match(source, /t\('unwired', \{ n: unwiredCount \}\)/, 'the folded row must render the +n unwired label')
  assert.match(source, /unwiredCount === 0 \? null/, 'the folded row must not render when everything is wired')
  // The fan geometry is derived (rows → midY / junction), not fixed arrays.
  assert.doesNotMatch(source, /rows: \[12, 27, 42/, 'fixed seven-row arrays must be gone')
  assert.match(source, /SIG\.row0 \+ index \* SIG\.rowStep/)
})

test('client: overview is one instrument tile — primary numeral, hairline-separated readouts, full-width interpreter footer', async () => {
  const { source } = await loadClientDefinition()
  assert.match(source, /className: 'eh-tile'/, 'overview must render a single instrument tile')
  assert.match(source, /className: 'eh-tile-main'/, 'the HOOKS readout must be the primary numeral block')
  assert.match(source, /\.eh-tile-main b \{[^}]*font-size: 38px/, 'primary numeral must be display-scale (36–40px band)')
  assert.match(source, /\.eh-tile-read \{[^}]*border-left: 1px solid var\(--dsw-alias-border-l2\)/, 'secondary readouts must be separated by hairlines')
  assert.match(source, /\.eh-tile-read b \{[^}]*font-size: 22px/, 'secondary readouts must sit in the 20–24px band')
  assert.match(source, /\.eh-tile-interp \{[^}]*border-top: 1px solid var\(--dsw-alias-border-l2\)/, 'interpreter row must be a full-width hairline-separated footer')
  // Mobile keeps the same hierarchy one step down, inside the same bands.
  assert.match(source, /\.eh-tile-main b \{ font-size: 36px; \}/, 'mobile primary numeral stays ≥36px')
  assert.match(source, /\.eh-tile-read b \{ font-size: 20px; \}/, 'mobile secondary readout stays ≥20px')
  // The equal-weight four-cell grid must be gone.
  assert.doesNotMatch(source, /\.eh-overview \{ display: grid/, 'the old equal-weight overview grid must be gone')
})

test('client: event→code rows share one aligned two-column grid', async () => {
  const { source } = await loadClientDefinition()
  assert.match(
    source,
    /\.eh-map-item \{ display: grid; grid-template-columns: minmax\(0, 1\.1fr\) minmax\(0, 1\.6fr\)/,
    'every event row must share the same column widths',
  )
  assert.match(source, /className: 'eh-map-count' \}, `×\$\{handles\.length\}`/, 'the handling-hook count must render on every row')
  // The event→code function must use its own aligned grid — never the
  // dictionary grid (which legitimately stays for the event dictionary).
  const mapStart = source.indexOf('function EventCodeMap')
  assert.ok(mapStart > 0, 'EventCodeMap function body must be locatable')
  const mapEnd = source.indexOf('\n    function ', mapStart + 1)
  const mapBody = source.slice(mapStart, mapEnd > mapStart ? mapEnd : mapStart + 4000)
  assert.match(mapBody, /className: 'eh-map'/, 'event→code must render the aligned map grid')
  assert.doesNotMatch(mapBody, /eh-dict/, 'event→code must not reuse the dictionary grid')
})

test('client: the stylesheet never carries literal colors', async () => {
  const { source } = await loadClientDefinition()
  const start = source.indexOf('const CSS = `')
  assert.ok(start > 0, 'CSS block must exist')
  const end = source.indexOf('`', start + 'const CSS = `'.length)
  assert.ok(end > start, 'CSS block must terminate')
  const css = source.slice(start, end)
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/, 'no hex colors in CSS — theme tokens only')
  assert.doesNotMatch(css, /\brgba?\(/, 'no literal rgb()/rgba() in CSS — theme tokens only')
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

test('client: recent runs render as a signal timeline — rail, state node, sparkline bar', async () => {
  const { source } = await loadClientDefinition()
  // The row is a grid whose rail spans every row of the li and cancels the
  // row padding with negative margins, so wrapped rows stay one continuous
  // hairline.
  assert.match(source, /\.eh-run \{[^}]*display: grid/, 'timeline row is a grid')
  assert.match(source, /\.eh-run-rail \{[^}]*grid-row: 1 \/ -1/, 'rail spans every row of the item')
  assert.match(source, /\.eh-run-rail \{[^}]*margin: -5px 0/, 'rail cancels row padding for continuity')
  // State node carriers: solid ok, hollow failed, half-filled timeout.
  assert.match(source, /\.eh-run-rail::before \{[^}]*background: var\(--dsw-alias-state-success-primary\)/, 'ok node is solid')
  assert.match(source, /\.eh-run\.fail \.eh-run-rail::before \{[^}]*background: transparent; border: 1\.5px solid var\(--dsw-alias-state-error-primary\)/, 'failed node is hollow')
  assert.match(source, /\.eh-run\.timeout \.eh-run-rail::before \{[^}]*linear-gradient\(90deg, var\(--dsw-alias-state-warn-primary\) 50%, transparent 50%\)/, 'timeout node is half-filled')
  // Sparkline: 4px square-ended track on a token mix, token bar, mono
  // uppercase stat; the bar width is proportional with an 8% floor.
  assert.match(source, /\.eh-run-meter-track \{[^}]*width: 120px; height: 4px/, 'track is 4px tall')
  assert.match(source, /\.eh-run-meter-bar \{[^}]*border-radius: 0/, 'bar is square-ended')
  assert.match(source, /\.eh-run-meter-bar \{[^}]*background: var\(--dsw-alias-label-secondary\)/, 'bar carries a token color')
  assert.match(source, /\.eh-run-label \{[^}]*text-transform: uppercase/, 'row label is uppercase')
  assert.match(source, /@media \(max-width: 480px\)[\s\S]*\.eh-run-meter-track \{ width: 40px; \}/, 'track shrinks to 40px on phones')
  assert.match(source, /Math\.max\(8, Math\.round\(\(\(Number\(run\.durationMs\) \|\| 0\) \/ maxMs\) \* 100\)/, 'bar width is proportional with an 8% floor')
  // The rail is decoration: aria-hidden.
  assert.match(source, /h\('span', \{ className: 'eh-run-rail', 'aria-hidden': true \}\)/, 'rail is aria-hidden')
})

test('client: collapsibles are actually styled (0fr→1fr grid rows + visibility flip)', async () => {
  const { source } = await loadClientDefinition()
  // Regression guard: RecentSection and the hook code block both mount
  // .eh-collapse; the stylesheet must carry the matching rules or the
  // output toggle is visually inert.
  assert.match(source, /\.eh-collapse \{[^}]*display: grid; grid-template-rows: 0fr; visibility: hidden/, 'collapsed state is 0fr + hidden')
  assert.match(source, /\.eh-collapse-open \{[^}]*grid-template-rows: 1fr; visibility: visible/, 'open state is 1fr + visible')
  assert.match(source, /\.eh-collapse-inner \{[^}]*overflow: hidden/, 'inner clips during the height animation')
  assert.match(source, /prefers-reduced-motion: reduce\)[\s\S]*\.eh-collapse \{ transition: none; \}/, 'collapse transition is instant under reduced motion')
})

test('client: section kickers are decorative — dot and number are aria-hidden', async () => {
  const { source } = await loadClientDefinition()
  // The kicker prefix never reaches assistive tech.
  assert.match(source, /h\('span', \{ className: 'eh-kick-dot', 'aria-hidden': true \}\)/, 'kicker dot is aria-hidden')
  assert.match(source, /h\('span', \{ className: 'eh-kick-num', 'aria-hidden': true \}, `\$\{n\} \/ `\)/, 'kicker number is aria-hidden')
  // Every numbered block heading carries a kicker; the overview heading
  // carries the dot only (no number — HOOKS owns 01).
  for (const [n, label] of [['01', 'hooksHeading'], ['02', 'eventCodeMapHeading'], ['03', 'recentHeading'], ['04', 'dictionaryHeading']]) {
    assert.ok(
      source.includes(`h(SecKick, { n: '${n}', label: t('${label}') })`),
      `heading ${label} must use kicker number ${n}`,
    )
  }
  assert.ok(source.includes(`h(SecKick, { label: t('overviewLabel') })`), 'overview kicker has no number')
  // Headings themselves are mono now.
  assert.match(source, /\.eh-heading \{[^}]*font-family: ui-monospace/, 'heading ink is mono')
})

test('client: the vertical signal map is a bus — stubs out of row edges into one trunk', async () => {
  const { source } = await loadClientDefinition()
  // Geometry contract: stubs leave the row right edge at rowEndX and meet
  // the fixed-x trunk; the rails are full width so no corner dies.
  assert.match(source, /rowEndX: 146/, 'stubs start at the row right edge')
  assert.match(source, /trunkX: 188/, 'one fixed-x trunk')
  assert.match(source, /hooks: \{ x: 8, w: 224, h: 34 \}/, 'HOOKS rail is full width')
  assert.match(source, /executor: \{ x: 8, w: 224, h: 44 \}/, 'EXECUTOR rail is full width')
  // Stubs are straight segments, not curves through empty space.
  assert.match(source, /const verticalWire = \(\) => y => `M \$\{SIGV\.rowEndX\} \$\{y\} L \$\{SIGV\.trunkX\} \$\{y\}`/, 'vertical wire is a straight stub')
  assert.match(source, /d: `M \$\{SIGV\.trunkX\} \$\{vRows\[0\] \?\? SIGV\.row0\} L \$\{SIGV\.trunkX\} \$\{vHooks\.y\}`/, 'trunk runs vertically from the first row to the HOOKS rail')
  // Junction dots sit on the trunk at each row, and the landing dot on the
  // rail edge.
  assert.match(source, /joints \? h\('circle', \{ cx: geo\.trunkX, cy: y, r: 1\.5, className: 'eh-sig-junction' \}\) : null/, 'connection dots on the trunk')
  assert.match(source, /cx: SIGV\.trunkX, cy: vHooks\.y, r: 2/, 'landing dot where the trunk meets the rail')
  // The old dead-zone geometry is gone.
  assert.doesNotMatch(source, /SIGV\.wireX/, 'old wireX geometry removed')
  assert.doesNotMatch(source, /SIGV\.junctionX/, 'old junctionX geometry removed')
  assert.doesNotMatch(source, /vJunctionY/, 'old junction row removed')
  assert.doesNotMatch(source, /minJunction/, 'old minJunction constant removed')
})

test('client: example code pane shows a real scroll cue (fade + in-block scroll)', async () => {
  const { source } = await loadClientDefinition()
  assert.match(source, /\.eh-script-fade::after \{[^}]*linear-gradient\(to right, transparent, var\(--dsw-alias-bg-base\)\)/, 'right-edge fade uses the block background token')
  assert.match(source, /\.eh-script-fade\.is-scrollable:not\(\.is-at-end\)::after \{ opacity: 1; \}/, 'fade only while content remains to the right')
  // The wrapper tracks scroll state and the dialog examples sit inside it.
  assert.match(source, /node\.scrollWidth > node\.clientWidth \+ 1/, 'scrollable detection')
  assert.match(source, /node\.scrollLeft \+ node\.clientWidth >= node\.scrollWidth - 1/, 'end-of-scroll detection')
  // The dialog opens with a size animation, so the first measurement can land
  // before the block has its final width — a ResizeObserver must re-measure.
  assert.match(source, /new ResizeObserver\(update\)/, 'resize re-measurement via ResizeObserver')
  assert.match(source, /observer\.disconnect\(\)/, 'observer is disconnected on unmount')
  // The wrapper never scrolls; the wrapped child is the scrollable block.
  assert.match(source, /wrapper\.firstElementChild \|\| wrapper/, 'measures the wrapped scrollable block, not the wrapper')
  assert.match(source, /h\(ScriptPane, null, h\('pre', \{ className: 'eh-script' \}, example\.code\)\)/, 'dialog examples are wrapped in the pane')
  assert.match(source, /prefers-reduced-motion: reduce\)[\s\S]*\.eh-script-fade::after \{ transition: none; \}/, 'fade transition is instant under reduced motion')
})

test('client: verdict is one mono uppercase line; phone map code wraps to two lines', async () => {
  const { source } = await loadClientDefinition()
  // Status · exit · duration share ONE span, so the carrier and the text
  // stay on the same line in both languages.
  assert.match(source, /h\('span', \{ className: `eh-verdict \$\{kind\}` \}, details \? `\$\{verdictText\} · \$\{details\}` : verdictText\)/, 'verdict folds details into one line')
  assert.match(source, /\.eh-result \.eh-verdict \{[^}]*font-weight: 600;[^}]*font-size: 11\.5px;[^}]*text-transform: uppercase/, 'verdict line is 11.5px/600 uppercase mono')
  // Phone event→code column wraps instead of truncating mid-token.
  assert.match(source, /@media \(max-width: 480px\)[\s\S]*\.eh-map-code \{ white-space: normal; overflow-wrap: anywhere;[\s\S]*-webkit-line-clamp: 2/, 'map code wraps to at most two lines on phones')
})
