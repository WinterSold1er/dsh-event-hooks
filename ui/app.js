/**
 * Event Hooks Studio front end.
 *
 * Everything on this page comes from the push server: one /api/state fetch
 * paints the desk, the /api/events SSE stream keeps it live, and the test
 * form posts to /api/test. One GSAP ticker drives the trace, the clock and
 * the uptime; under prefers-reduced-motion the ticker is replaced by a
 * static redraw on every new push.
 */

const $ = id => document.getElementById(id)

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

/* ---------------------------------------------------------------- */
/* Static content: event dictionary                                  */
/* ---------------------------------------------------------------- */

const EVENTS = [
  { name: 'turn-complete', label: 'Turn complete', meaning: 'A turn ended cleanly.' },
  { name: 'turn-error', label: 'Turn error', meaning: 'A turn ended with an error.' },
  { name: 'turn-aborted', label: 'Turn aborted', meaning: 'A turn was cancelled mid-flight.' },
  { name: 'turn-max-tokens', label: 'Max tokens', meaning: 'A step hit its output-token ceiling.' },
  { name: 'turn-blocked', label: 'Blocked', meaning: 'A turn was blocked before it could run.' },
  { name: 'needs-input', label: 'Needs input', meaning: 'The agent asked a structured question.' },
  { name: 'needs-approval', label: 'Needs approval', meaning: 'An approval prompt is waiting for you.' },
]

const BADGE_CLASS = {
  'turn-complete': 'badge-complete',
  'turn-error': 'badge-terminal',
  'turn-aborted': 'badge-terminal',
  'turn-max-tokens': 'badge-terminal',
  'turn-blocked': 'badge-terminal',
  'needs-input': 'badge-attention',
  'needs-approval': 'badge-attention',
  test: 'badge-test',
  push: 'badge-push',
}

const BADGE_LABEL = Object.fromEntries(EVENTS.map(item => [item.name, item.label]))
BADGE_LABEL.test = 'Test'
BADGE_LABEL.push = 'Push'

// The phone payload keeps its original shape (title/content only), so pushes
// from the plugin are mapped back to event names through their titles.
const TITLE_TO_EVENT = {
  'DSH 会话完成': 'turn-complete',
  'DSH 会话出错': 'turn-error',
  'DSH 会话已中止': 'turn-aborted',
  'DSH 会话触及输出上限': 'turn-max-tokens',
  'DSH 会话被阻塞': 'turn-blocked',
  'DSH 等待你的选择': 'needs-input',
  'DSH 请求授权': 'needs-approval',
}

function eventOf(entry) {
  if (entry.source && entry.source !== 'push') return entry.source
  if (TITLE_TO_EVENT[entry.title]) return TITLE_TO_EVENT[entry.title]
  return 'push'
}

/* ---------------------------------------------------------------- */
/* Formatting helpers                                                */
/* ---------------------------------------------------------------- */

const pad = (value, width = 2) => String(value).padStart(width, '0')

function formatClock(date) {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function formatStamp(iso) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return `${formatClock(date)}.${pad(date.getMilliseconds(), 3)}`
}

function formatDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
}

function formatUptime(startedAt) {
  if (!startedAt) return '00:00:00'
  return formatDuration(Date.now() - startedAt)
}

// Real payload text for display; empty or whitespace-only reads as nothing,
// so callers substitute their own placeholder ('(untitled)', '—') instead of
// letting a blank cell collapse the row rhythm.
const payloadText = value => (typeof value === 'string' ? value.trim() : '')

/* ---------------------------------------------------------------- */
/* DOM references                                                    */
/* ---------------------------------------------------------------- */

const els = {
  clock: $('clock'),
  clockDate: $('clock-date'),
  phoneState: $('phone-state'),
  clients: $('stat-clients'),
  seq: $('stat-seq'),
  delivered: $('stat-delivered'),
  uptime: $('stat-uptime'),
  feedState: $('feed-state'),
  endpoint: $('endpoint'),
  connection: $('connection'),
  lastDelivery: $('last-delivery'),
  testForm: $('test-form'),
  testTitle: $('test-title'),
  testContent: $('test-content'),
  testSend: $('test-send'),
  testResult: $('test-result'),
  logBody: $('log-body'),
  hooksList: $('hooks-list'),
  hooksEmpty: $('hooks-empty'),
  copyPatch: $('copy-patch'),
  patchExample: $('patch-example'),
  interpPython: $('interp-python'),
  interpShell: $('interp-shell'),
  dict: $('event-dict'),
  footVersion: $('foot-version'),
  trace: $('trace'),
}

/* ---------------------------------------------------------------- */
/* Live state                                                        */
/* ---------------------------------------------------------------- */

const state = {
  version: '',
  startedAt: 0,
  seq: 0,
  delivered: 0,
  wsClients: 0,
  recent: [],
  notifyEvents: [],
}

function renderStatus() {
  const online = state.wsClients > 0
  els.phoneState.textContent = online ? 'ONLINE' : 'OFFLINE'
  els.phoneState.className = `state ${online ? 'state-on' : 'state-off'}`
  els.clients.textContent = String(state.wsClients)
  els.seq.textContent = String(state.seq)
  els.delivered.textContent = String(state.delivered)
  els.connection.textContent = state.wsClients === 0
    ? '0 phones connected'
    : `${state.wsClients} phone${state.wsClients === 1 ? '' : 's'} connected`

  const latest = state.recent[0]
  els.lastDelivery.textContent = latest
    ? `${formatStamp(latest.time)} · ${payloadText(latest.title) || '(untitled)'}`
    : 'No pushes recorded yet'
}

function renderEndpoint(endpoint) {
  if (!endpoint) return
  const host = endpoint.host === '0.0.0.0' || endpoint.host === '::' || endpoint.host === ''
    ? window.location.hostname
    : endpoint.host
  els.endpoint.textContent = `ws://${host}:${endpoint.port}${endpoint.path}`
}

/* ---------------------------------------------------------------- */
/* Event log                                                         */
/* ---------------------------------------------------------------- */

const LOG_LIMIT = 50

function logRow(entry) {
  const event = eventOf(entry)
  const row = document.createElement('tr')

  const typeCell = document.createElement('td')
  const badge = document.createElement('span')
  badge.className = `badge ${BADGE_CLASS[event] ?? 'badge-push'}`
  badge.textContent = BADGE_LABEL[event] ?? event
  typeCell.append(badge)

  const signalCell = document.createElement('td')
  const title = document.createElement('span')
  title.className = 'signal-title'
  title.textContent = payloadText(entry.title) || '(untitled)'
  signalCell.append(title)
  // The body line always renders — empty content reads as an em dash — so a
  // short or missing payload never collapses the ledger's row rhythm.
  const body = document.createElement('span')
  body.className = 'signal-body'
  body.textContent = payloadText(entry.content) || '—'
  signalCell.append(body)

  const timeCell = document.createElement('td')
  timeCell.className = 'num'
  timeCell.textContent = formatStamp(entry.time)

  const deliveredCell = document.createElement('td')
  deliveredCell.className = 'num'
  deliveredCell.textContent = String(entry.delivered ?? 0)

  row.append(typeCell, signalCell, timeCell, deliveredCell)
  return row
}

function emptyRow() {
  const row = document.createElement('tr')
  row.className = 'log-empty'
  const cell = document.createElement('td')
  cell.colSpan = 4
  cell.textContent = 'No pushes recorded in this session yet. The relay starts logging the '
    + 'moment an event fires or a test push is sent.'
  row.append(cell)
  return row
}

function trimLog() {
  while (els.logBody.querySelectorAll('tr:not(.log-empty)').length > LOG_LIMIT) {
    const rows = els.logBody.querySelectorAll('tr:not(.log-empty)')
    rows[rows.length - 1].remove()
  }
}

function prependLogRow(entry, animate = true) {
  const empty = els.logBody.querySelector('.log-empty')
  if (empty) empty.remove()
  const row = logRow(entry)
  els.logBody.prepend(row)
  trimLog()
  if (animate && !reducedMotion && window.gsap) {
    window.gsap.from(row, {
      opacity: 0,
      scale: 1.03,
      rotate: -0.4,
      transformOrigin: 'left center',
      duration: 0.3,
      ease: 'power2.out',
    })
  }
}

function renderRecent() {
  els.logBody.replaceChildren()
  if (state.recent.length === 0) {
    els.logBody.append(emptyRow())
    return
  }
  for (const entry of state.recent) els.logBody.append(logRow(entry))
}

/* ---------------------------------------------------------------- */
/* Seismograph trace                                                 */
/* ---------------------------------------------------------------- */

const WINDOW_SECONDS = 30
const strikes = [] // { t: seconds-since-epoch, strength }

const traceCanvas = els.trace
const traceCtx = traceCanvas.getContext('2d')
let traceWidth = 0
let traceHeight = 0

function sizeTrace() {
  const rect = traceCanvas.parentElement.getBoundingClientRect()
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  traceWidth = Math.max(0, Math.floor(rect.width))
  traceHeight = Math.max(0, Math.floor(rect.height))
  if (traceWidth === 0 || traceHeight === 0) return
  traceCanvas.width = Math.floor(traceWidth * dpr)
  traceCanvas.height = Math.floor(traceHeight * dpr)
  traceCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
}

function strikeSignal(now, t0, strength) {
  const dt = now - t0
  if (dt < 0) return 0
  // 60 ms attack, ~1.1 s decay, damped oscillation like a needle on paper.
  const attack = Math.min(1, dt / 0.06)
  return strength * attack * Math.exp(-dt / 0.45) * Math.sin(dt * 26)
}

function signalAt(now, breathing) {
  let value = 0
  if (breathing) {
    // 6 s breath plus a very slow drift: the desk is never dead, but the
    // idle needle stays close to the paper.
    value += 1.5 * Math.sin((now * 2 * Math.PI) / 6)
    value += 0.7 * Math.sin((now * 2 * Math.PI) / 17)
  }
  for (const strike of strikes) value += strikeSignal(now, strike.t, strike.strength)
  return value
}

function drawTrace(now, breathing) {
  if (traceWidth === 0 || traceHeight === 0) return
  const midY = traceHeight / 2
  const pxPerSecond = traceWidth / WINDOW_SECONDS

  traceCtx.clearRect(0, 0, traceWidth, traceHeight)

  // time ruling: three faint verticals at the axis labels (T-30s / T-15s /
  // NOW), so the chart paper reads measured before any strike lands
  traceCtx.strokeStyle = 'rgba(110, 103, 91, 0.32)'
  traceCtx.lineWidth = 1
  const rulingBottom = traceHeight - 22
  for (const x of [0.5, Math.round(traceWidth / 2) + 0.5, traceWidth - 0.5]) {
    traceCtx.beginPath()
    traceCtx.moveTo(x, 0)
    traceCtx.lineTo(x, rulingBottom)
    traceCtx.stroke()
  }

  // baseline
  traceCtx.strokeStyle = 'rgba(110, 103, 91, 0.5)'
  traceCtx.lineWidth = 1
  traceCtx.beginPath()
  traceCtx.moveTo(0, Math.round(midY) + 0.5)
  traceCtx.lineTo(traceWidth, Math.round(midY) + 0.5)
  traceCtx.stroke()

  // recorded ticks: one ink mark per strike, inside the window
  traceCtx.strokeStyle = '#14120f'
  traceCtx.lineWidth = 1.5
  for (const strike of strikes) {
    const age = now - strike.t
    if (age < 0 || age > WINDOW_SECONDS) continue
    const x = traceWidth - age * pxPerSecond
    traceCtx.globalAlpha = Math.max(0.15, 1 - age / WINDOW_SECONDS)
    traceCtx.beginPath()
    traceCtx.moveTo(x, midY + 6)
    traceCtx.lineTo(x, midY + 14)
    traceCtx.stroke()
  }
  traceCtx.globalAlpha = 1

  // the vermilion needle stroke
  traceCtx.strokeStyle = '#d93a1f'
  traceCtx.lineWidth = 1.6
  traceCtx.lineJoin = 'round'
  traceCtx.beginPath()
  const step = 2 // px between samples; smooth enough, cheap enough
  for (let x = 0; x <= traceWidth; x += step) {
    const t = now - (traceWidth - x) / pxPerSecond
    const y = midY - signalAt(t, breathing) * 9
    if (x === 0) traceCtx.moveTo(x, y)
    else traceCtx.lineTo(x, y)
  }
  traceCtx.stroke()
}

function strikeNow(strength = 1) {
  strikes.push({ t: Date.now() / 1000, strength })
  const cutoff = Date.now() / 1000 - WINDOW_SECONDS - 2
  while (strikes.length > 0 && strikes[0].t < cutoff) strikes.shift()
  if (strikes.length > 40) strikes.splice(0, strikes.length - 40)
  if (reducedMotion) drawTrace(Date.now() / 1000, false)
}

/* ---------------------------------------------------------------- */
/* Single clock: ticker drives trace, clock and uptime               */
/* ---------------------------------------------------------------- */

let lastClockSecond = -1

function tick() {
  const now = Date.now()
  const date = new Date(now)
  const second = date.getSeconds()
  if (second !== lastClockSecond) {
    lastClockSecond = second
    els.clock.textContent = formatClock(date)
    els.clockDate.textContent = date.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: '2-digit',
    }).toUpperCase()
    els.uptime.textContent = formatUptime(state.startedAt)
  }
  drawTrace(now / 1000, true)
}

function startTicker() {
  if (reducedMotion || !window.gsap) {
    // Static desk: paint once, repaint on every new strike.
    els.clock.textContent = formatClock(new Date())
    els.uptime.textContent = formatUptime(state.startedAt)
    sizeTrace()
    drawTrace(Date.now() / 1000, false)
    return
  }
  window.gsap.ticker.add(tick)
  window.gsap.ticker.fps(60)
}

/* ---------------------------------------------------------------- */
/* Panels fed by /api/state                                          */
/* ---------------------------------------------------------------- */

function renderHooks(hooks) {
  els.hooksList.replaceChildren()
  if (!hooks || hooks.length === 0) {
    els.hooksList.hidden = true
    els.hooksEmpty.hidden = false
    return
  }
  els.hooksList.hidden = false
  els.hooksEmpty.hidden = true
  for (const hook of hooks) {
    const item = document.createElement('li')
    if (!hook.enabled) item.classList.add('hook-off')

    const name = document.createElement('span')
    name.className = 'hook-name'
    name.textContent = hook.name

    const events = document.createElement('span')
    events.className = 'hook-events'
    for (const eventName of hook.events ?? []) {
      const tag = document.createElement('span')
      tag.className = 'hook-event-tag'
      tag.textContent = eventName
      events.append(tag)
    }

    const meta = document.createElement('span')
    meta.className = 'hook-meta'
    const parts = [`runtime: ${hook.runtime}`, `timeout: ${hook.timeoutMs} ms`, hook.enabled ? 'enabled' : 'disabled']
    if (hook.file) parts.push(`file: ${hook.file}`)
    if (hook.script) parts.push('inline script')
    meta.textContent = parts.join(' · ')

    item.append(name, events, meta)
    els.hooksList.append(item)
  }
}

function renderDictionary(notifyEvents) {
  const defaults = new Set(notifyEvents ?? [])
  els.dict.replaceChildren()
  for (const item of EVENTS) {
    const group = document.createElement('div')
    const term = document.createElement('dt')
    term.textContent = item.name
    if (defaults.has(item.name)) {
      const mark = document.createElement('span')
      mark.className = 'dict-default'
      mark.textContent = 'Default push'
      term.append(mark)
    }
    const definition = document.createElement('dd')
    definition.textContent = item.meaning
    group.append(term, definition)
    els.dict.append(group)
  }
}

async function loadState() {
  try {
    const response = await fetch('/api/state', { cache: 'no-store' })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const data = await response.json()
    state.version = data.version ?? ''
    state.startedAt = data.startedAt ?? 0
    state.seq = data.seq ?? 0
    state.delivered = data.delivered ?? 0
    state.wsClients = data.ws_clients ?? 0
    state.recent = Array.isArray(data.recent) ? data.recent : []
    state.notifyEvents = data.notify?.events ?? []

    els.footVersion.textContent = `EVENT HOOKS v${state.version || '0.0.0'}`
    renderEndpoint(data.endpoint)
    renderHooks(data.hooks)
    renderDictionary(state.notifyEvents)
    els.interpPython.textContent = data.interpreters?.python ?? 'python3'
    els.interpShell.textContent = data.interpreters?.shell ?? '/bin/bash'
    renderRecent()
    renderStatus()
    return true
  } catch {
    setFeedState('error')
    return false
  }
}

/* ---------------------------------------------------------------- */
/* Live feed: SSE                                                    */
/* ---------------------------------------------------------------- */

let feedEverOpened = false
let feedSource

function setFeedState(kind) {
  const map = {
    connecting: ['CONNECTING', 'state-wait'],
    live: ['LIVE', 'state-on'],
    reconnecting: ['RECONNECTING', 'state-wait'],
    error: ['FEED ERROR', 'state-off'],
  }
  const [text, className] = map[kind]
  els.feedState.textContent = text
  els.feedState.className = `state ${className}`
}

function connectFeed() {
  const source = (feedSource = new EventSource('/api/events'))
  source.onopen = () => {
    if (!feedEverOpened) {
      feedEverOpened = true
      setFeedState('live')
    } else {
      // Reconnected after a drop: resync counters from the source of truth.
      setFeedState('live')
      loadState()
    }
  }
  source.onmessage = event => {
    let frame
    try {
      frame = JSON.parse(event.data)
    } catch {
      return
    }
    state.seq += 1
    state.delivered += frame.delivered ?? 0
    const entry = {
      id: frame.payload?.id,
      title: frame.payload?.title ?? '',
      content: frame.payload?.content ?? '',
      time: frame.time ?? new Date().toISOString(),
      delivered: frame.delivered ?? 0,
      source: frame.event ?? 'push',
    }
    state.recent.unshift(entry)
    if (state.recent.length > LOG_LIMIT) state.recent.length = LOG_LIMIT
    prependLogRow(entry)
    strikeNow(frame.event === 'test' ? 0.8 : 1)
    renderStatus()
  }
  source.onerror = () => {
    // EventSource retries on its own (retry: 3000 from the server).
    setFeedState(feedEverOpened ? 'reconnecting' : 'error')
  }
}

// Navigating away (the desk links to itself and to the 404) closes the
// stream before the document dies, so the browser never records an aborted
// request during a page change.
window.addEventListener('pagehide', () => {
  feedSource?.close()
  feedSource = undefined
})

/* ---------------------------------------------------------------- */
/* Test form                                                         */
/* ---------------------------------------------------------------- */

els.testForm.addEventListener('submit', async event => {
  event.preventDefault()
  const title = els.testTitle.value.trim()
  const content = els.testContent.value
  if (title === '') {
    els.testResult.textContent = 'Title is required.'
    els.testResult.className = 'test-result is-bad'
    els.testTitle.focus()
    return
  }
  els.testSend.disabled = true
  els.testResult.textContent = 'Sending…'
  els.testResult.className = 'test-result'
  try {
    const response = await fetch('/api/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, content }),
    })
    const data = await response.json()
    if (!response.ok || !data.ok) {
      els.testResult.textContent = data.error ?? `Request failed (HTTP ${response.status}).`
      els.testResult.className = 'test-result is-bad'
      return
    }
    if (data.delivered > 0) {
      els.testResult.textContent = `Delivered to ${data.clients} phone${data.clients === 1 ? '' : 's'} · id ${data.id.slice(0, 8)}`
    } else {
      els.testResult.textContent = `Published (delivered to 0 phones, none connected) · id ${data.id.slice(0, 8)}`
    }
    els.testResult.className = 'test-result is-ok'
  } catch {
    els.testResult.textContent = 'Could not reach the push server.'
    els.testResult.className = 'test-result is-bad'
  } finally {
    els.testSend.disabled = false
  }
})

/* ---------------------------------------------------------------- */
/* Copy example                                                      */
/* ---------------------------------------------------------------- */

els.copyPatch.addEventListener('click', async () => {
  const text = els.patchExample.textContent
  let copied = false
  try {
    await navigator.clipboard.writeText(text)
    copied = true
  } catch {
    // Fallback for non-secure contexts without clipboard permission.
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.append(area)
    area.select()
    try {
      copied = document.execCommand('copy')
    } catch {
      copied = false
    }
    area.remove()
  }
  els.copyPatch.textContent = copied ? 'Copied' : 'Copy failed'
  window.setTimeout(() => {
    els.copyPatch.textContent = 'Copy example'
  }, 1600)
})

/* ---------------------------------------------------------------- */
/* Boot                                                              */
/* ---------------------------------------------------------------- */

const traceObserver = new ResizeObserver(() => {
  sizeTrace()
  if (reducedMotion) drawTrace(Date.now() / 1000, false)
})
traceObserver.observe(traceCanvas.parentElement)

async function boot() {
  const loaded = await loadState()
  // Seed the trace with recent pushes so the desk never opens empty-tailed.
  for (const entry of state.recent.slice(0, 12)) {
    const t = Date.parse(entry.time)
    if (Number.isNaN(t)) continue
    const age = (Date.now() - t) / 1000
    if (age >= 0 && age < WINDOW_SECONDS) {
      strikes.push({ t: t / 1000, strength: entry.source === 'test' ? 0.8 : 1 })
    }
  }
  sizeTrace()
  startTicker()
  connectFeed()
  if (loaded && !reducedMotion && window.gsap) {
    window.gsap.from('.masthead, .relay > .trace-panel, .relay > .phone-panel, .log-head, .table-wrap, .manifests > .panel, .foot', {
      opacity: 0,
      y: 10,
      duration: 0.5,
      ease: 'power2.out',
      stagger: 0.06,
      clearProps: 'transform,opacity',
    })
  }
}

boot()
