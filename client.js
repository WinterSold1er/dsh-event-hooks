/**
 * dsh-event-hooks — browser half: the Settings → Event hooks instrument panel.
 *
 * Loaded by the DSH client module loader as a lazy factory (id === package
 * name). React comes from the browser module table; no Harness Client package
 * is required — every control below is written inline and styled with host
 * theme tokens (--dsw-alias-*). All data comes from the plugin's owner-only
 * JSON routes under /plugin/event-hooks; the user notification service is
 * never called from the browser directly.
 */
window.__ModuleLoader__.load({
  id: 'dsh-event-hooks',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    const NS = 'eventHooks'
    const API = '/plugin/event-hooks'
    const STYLE_ID = 'dsh-event-hooks-styles'
    const DEFAULT_SERVICE_URL = 'http://127.0.0.1:18765'

    const EVENT_NAMES = [
      'turn-complete',
      'turn-error',
      'turn-aborted',
      'turn-max-tokens',
      'turn-blocked',
      'needs-input',
      'needs-approval',
    ]

    // Signal-map geometry in SVG user units. One semantic model, two
    // layouts: SIG is the desktop horizontal map (seven event rows fan into
    // a junction at x=140, a trunk runs through the HOOKS node, one link
    // reaches the PHONE node); SIGV is the ≤480px vertical compact map —
    // the same seven ticks fan downward into a junction, then HOOKS and
    // PHONE stack vertically so nothing ever clips on a phone screen.
    const SIG = {
      rows: [12, 27, 42, 57, 72, 87, 102],
      midY: 57,
      tickX: 3,
      labelX: 12,
      // lineX leaves room for the longest label (turn-max-tokens, 15 chars)
      // at the 14.5px desktop label size + 0.04em tracking, even with a wide
      // monospace fallback (0.65em advance): 12 + 15×0.69×14.5 ≈ 162 < 166.
      lineX: 166,
      junctionX: 194,
      hooks: { x: 224, y: 37, w: 100, h: 40 },
      phone: { x: 430, y: 37, w: 100, h: 40 },
      capDy: 15.5,
      countDy: 32,
    }
    const SIGV = {
      rows: [10, 30, 50, 70, 90, 110, 130],
      tickX: 8,
      labelX: 18,
      wireX: 132,
      junctionX: 170,
      junctionY: 150,
      hooks: { x: 120, y: 162, w: 100, h: 34 },
      phone: { x: 120, y: 206, w: 100, h: 34 },
      capDy: 14,
      countDy: 29,
      endY: 240,
    }

    // ------------------------------------------------------------------
    // Locale dictionaries (English baseline + Chinese).
    // ------------------------------------------------------------------
    const en = {
      nav: 'Event hooks',
      title: 'Event hooks',
      tagline: 'Python or shell code that runs when DSH events happen.',
      online: 'ONLINE',
      offline: 'OFFLINE',
      latency: '{ms} ms',
      retry: 'Retry',
      checking: 'Checking…',
      hooksCount: '{n} hooks',
      overviewLabel: 'Overview',
      runsStat: 'Runs · last {n}',
      eventsStat: 'Events · of {n}',
      successStat: 'Success rate',
      runsLabel: 'last {n} runs',
      interpretersLabel: 'Interpreters',
      hooksHeading: 'Hooks',
      hooksEmpty: 'No hooks configured — add one in cordis.patch.yml.',
      runTest: 'Run test',
      running: 'Running…',
      showScript: 'Show script',
      hideScript: 'Hide script',
      disabledTag: 'disabled',
      timeoutLabel: 'timeout {ms} ms',
      resultOk: 'OK',
      resultFail: 'FAILED',
      resultTimeout: 'TIMEOUT',
      exitLabel: 'exit {code}',
      signalLabel: 'signal {signal}',
      durationLabel: '{ms} ms',
      recentHeading: 'Recent runs',
      // The empty state must only point at controls that actually exist on
      // screen: with zero hooks there is no Run test button yet, so the
      // no-hooks variant points at the example-hook copy entry instead and
      // never quotes a button that is not rendered.
      recentEmptyNoHooks: 'Nothing recorded yet. Runs only come from hooks — copy the example hook under Phone notification below into cordis.patch.yml; every fired run and test run will be logged here.',
      recentEmptyWithHooks: 'Nothing recorded yet. Use Run test on a hook in the Hooks list above, or wait for a matching event — runs appear here.',
      showOutput: 'Show output',
      hideOutput: 'Hide output',
      dictionaryHeading: 'Event dictionary',
      phoneHeading: 'Phone notification',
      phoneNote: 'Push delivery is not built into the plugin — it is your user service’s job (for example event-hooks-studio). The test button sends one real notification through it.',
      serviceUrlLabel: 'Service URL',
      sampleHeading: 'Example hook',
      copy: 'Copy',
      copied: 'Copied',
      sendTest: 'Send test notification',
      sending: 'Sending…',
      sentTo: 'Delivered to {n} phone(s).',
      sentNone: 'Service answered, but no phone is connected.',
      sendFailed: 'Service unreachable — check that it is running.',
      serviceUnreachable: 'service unreachable',
      loadFailed: 'Could not load panel data.',
      refresh: 'Refresh',
      interpreterHint: 'Set interpreters.python / interpreters.shell in cordis.patch.yml',
      statusSummaryLoading: 'Event hooks panel: loading configuration and service status.',
      statusSummaryHead: 'Event hooks panel: {hooks} hooks configured, covering {events} of {total} event types. Notification service ',
      statusLatency: ' · {ms} ms latency',
      statusSummaryRuns: '. {n} runs recorded recently.',
      signalOnline: 'Signal route: {hooks} hooks configured, covering {events} of {total} event types. Service online, {ms} ms latency.',
      signalOnlinePlain: 'Signal route: {hooks} hooks configured, covering {events} of {total} event types. Service online.',
      signalOffline: 'Signal route: {hooks} hooks configured, covering {events} of {total} event types. Service offline.',
      evConfigured: '{event} · configured',
      evUnconfigured: '{event} · not configured',
      hooksNodeTitle: 'Hooks node · {n} hooks configured',
      phoneTitleOnline: 'Phone node · service online · {ms} ms latency',
      phoneTitleOnlinePlain: 'Phone node · service online',
      phoneTitleOffline: 'Phone node · service offline',
      serviceBarOffline: 'Notification service unreachable.',
      sendOfflineNote: 'The service is offline — start it, then retry.',
      'ev.turn-complete': 'A turn ended cleanly; the agent is waiting for you.',
      'ev.turn-error': 'A turn ended with an error.',
      'ev.turn-aborted': 'A turn was cancelled (payload carries cancelKind).',
      'ev.turn-max-tokens': 'A step hit its output-token ceiling.',
      'ev.turn-blocked': 'A turn was blocked.',
      'ev.needs-input': 'The agent asked a structured question.',
      'ev.needs-approval': 'An approval prompt is waiting for you.',
      'ev.test': 'Manual test run from this panel.',
    }

    const zh = {
      nav: '事件钩子',
      title: '事件钩子',
      tagline: '当 DSH 事件发生时运行 Python 或 shell 代码。',
      online: '在线',
      offline: '离线',
      latency: '{ms} 毫秒',
      retry: '重试',
      checking: '检查中…',
      hooksCount: '{n} 个钩子',
      overviewLabel: '概览',
      runsStat: '运行 · 近 {n} 次',
      eventsStat: '事件 · 共 {n} 个',
      successStat: '成功率',
      runsLabel: '近 {n} 次运行',
      interpretersLabel: '解释器',
      hooksHeading: '钩子',
      hooksEmpty: '尚未配置钩子 —— 请在 cordis.patch.yml 中添加。',
      runTest: '运行测试',
      running: '运行中…',
      showScript: '查看脚本',
      hideScript: '收起脚本',
      disabledTag: '已停用',
      timeoutLabel: '超时 {ms} 毫秒',
      resultOk: '成功',
      resultFail: '失败',
      resultTimeout: '超时',
      exitLabel: '退出码 {code}',
      signalLabel: '信号 {signal}',
      durationLabel: '{ms} 毫秒',
      recentHeading: '最近运行',
      // 与 en 对应：0 钩子时不引用尚不存在的「运行测试」按钮，只指向真实
      // 存在的入口（「手机通知」标题下的示例钩子 + 复制按钮）。
      recentEmptyNoHooks: '还没有运行记录。运行只会由钩子产生——可先在下方「手机通知」里复制示例钩子，写入 cordis.patch.yml；之后每次触发与试跑都会记录在这里。',
      recentEmptyWithHooks: '还没有运行记录。在上方「钩子」列表里点「运行测试」，或等待匹配事件触发，运行会出现在这里。',
      showOutput: '查看输出',
      hideOutput: '收起输出',
      dictionaryHeading: '事件字典',
      phoneHeading: '手机通知',
      phoneNote: '推送不是插件内置功能，由你自己的用户服务承担（例如 event-hooks-studio）。「发送测试通知」会通过它真实发送一条通知。',
      serviceUrlLabel: '服务地址',
      sampleHeading: '示例钩子',
      copy: '复制',
      copied: '已复制',
      sendTest: '发送测试通知',
      sending: '发送中…',
      sentTo: '已送达 {n} 台手机。',
      sentNone: '服务已响应，但没有手机连接。',
      sendFailed: '服务不可达 —— 请确认服务正在运行。',
      serviceUnreachable: '服务不可达',
      loadFailed: '面板数据加载失败。',
      refresh: '刷新',
      interpreterHint: '在 cordis.patch.yml 中设置 interpreters.python / interpreters.shell',
      statusSummaryLoading: '事件钩子面板：正在加载配置与服务状态。',
      statusSummaryHead: '事件钩子面板：已配置 {hooks} 个钩子，覆盖 {total} 类事件中的 {events} 类。通知服务',
      statusLatency: '，延迟 {ms} 毫秒',
      statusSummaryRuns: '。最近记录 {n} 次运行。',
      signalOnline: '信号路由：已配置 {hooks} 个钩子，覆盖 {total} 类事件中的 {events} 类。服务在线，延迟 {ms} 毫秒。',
      signalOnlinePlain: '信号路由：已配置 {hooks} 个钩子，覆盖 {total} 类事件中的 {events} 类。服务在线。',
      signalOffline: '信号路由：已配置 {hooks} 个钩子，覆盖 {total} 类事件中的 {events} 类。服务离线。',
      evConfigured: '{event} · 已配置',
      evUnconfigured: '{event} · 未配置',
      hooksNodeTitle: '钩子汇聚节点 · 已配置 {n} 个钩子',
      phoneTitleOnline: '手机节点 · 服务在线 · 延迟 {ms} 毫秒',
      phoneTitleOnlinePlain: '手机节点 · 服务在线',
      phoneTitleOffline: '手机节点 · 服务离线',
      serviceBarOffline: '通知服务不可达。',
      sendOfflineNote: '服务离线 —— 启动服务后重试。',
      'ev.turn-complete': '回合正常结束，智能体在等你。',
      'ev.turn-error': '回合因错误结束。',
      'ev.turn-aborted': '回合被取消（payload 带 cancelKind）。',
      'ev.turn-max-tokens': '某一步达到输出 token 上限。',
      'ev.turn-blocked': '回合被拦截。',
      'ev.needs-input': '智能体提出了结构化问题。',
      'ev.needs-approval': '有审批提示等待处理。',
      'ev.test': '来自本面板的手动测试运行。',
    }

    // ------------------------------------------------------------------
    // Styles: host theme tokens only; literal colors never appear here.
    // ------------------------------------------------------------------
    const CSS = `
.eh-root { display: flex; flex-direction: column; gap: 12px; padding: 2px 2px 20px; color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 1.45; --eh-ease: cubic-bezier(0.22, 0.75, 0.25, 1); }
.eh-sec { background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 12px 14px; animation: eh-rise 0.34s cubic-bezier(0.22, 0.75, 0.25, 1) backwards; }
.eh-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.eh-title { margin: 0; font-size: 15px; font-weight: 650; letter-spacing: -0.01em; }
.eh-tagline { margin: 3px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12px; max-width: 34em; }
.eh-pill { display: inline-flex; align-items: center; gap: 6px; flex: none; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); border-radius: 999px; padding: 5px 10px; min-height: 24px; font-size: 11px; font-weight: 600; letter-spacing: 0.04em; cursor: pointer; color: var(--dsw-alias-label-secondary); transition: border-color 160ms ease, color 160ms ease, background-color 160ms ease; }
.eh-pill:hover { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-label-primary); }
/* Offline pill: dashed hairline — the same "dashed = unavailable" language
   as the empty states and the signal map's offline links. */
.eh-pill-off { border-style: dashed; }
.eh-pill .eh-latency { font-weight: 400; font-variant-numeric: tabular-nums; }
.eh-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: var(--dsw-alias-state-idle-primary); position: relative; transition: background-color 160ms ease; }
.eh-dot.on { background: var(--dsw-alias-state-success-primary); }
.eh-dot.on::after { content: ''; position: absolute; inset: -3px; border-radius: 50%; border: 1px solid var(--dsw-alias-state-success-primary); animation: eh-pulse 2.2s ease-out infinite; }
.eh-dot.bad { background: var(--dsw-alias-state-error-primary); }
/* KPI cells — the panel's typographic signature: display-scale tabular
   numerals with tight tracking (the number IS the image), one small label
   separated from the numeral baseline. Interpreter paths live in a
   full-width row that wraps instead of truncating, with a mono hint on
   where to set them. Sentences stay in the section empty states. */
.eh-overview { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 14px; }
.eh-stat { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.eh-stat b { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-variant-numeric: tabular-nums; font-size: 36px; font-weight: 600; line-height: 1; letter-spacing: -0.025em; }
.eh-stat span { color: var(--dsw-alias-label-secondary); font-size: 11px; margin-top: 4px; }
/* One-shot 180ms slide-in for numerals that changed since the previous
   render; first paint and unchanged polls stay still. */
.eh-kpi-in { animation: eh-kpi-in 180ms var(--eh-ease); }
.eh-stat-wide { grid-column: 1 / -1; border-top: 1px solid var(--dsw-alias-border-l1); margin-top: 2px; padding-top: 8px; }
.eh-stat-wide b { font-size: 11.5px; font-weight: 500; line-height: 1.5; letter-spacing: 0; white-space: normal; overflow-wrap: anywhere; }
.eh-hint { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; line-height: 1.45; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.eh-stat .eh-hint { margin-top: 1px; }
.eh-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin: 0 0 8px; font-size: 11px; font-weight: 650; letter-spacing: 0.08em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); }
.eh-heading .eh-count { font-weight: 400; letter-spacing: 0; text-transform: none; }
.eh-list { display: flex; flex-direction: column; list-style: none; margin: 0; padding: 0; }
.eh-hook { border-top: 1px solid var(--dsw-alias-border-l1); padding: 8px 0; }
.eh-hook:first-child { border-top: none; padding-top: 0; }
.eh-hook:last-child { padding-bottom: 0; }
.eh-hookrow { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.eh-hookname { font-weight: 650; font-size: 12.5px; }
.eh-hooktags { display: inline-flex; align-items: center; gap: 4px; flex-wrap: wrap; min-width: 0; }
.eh-hookactions { display: inline-flex; align-items: center; gap: 6px; }
.eh-chip { display: inline-flex; align-items: center; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); border-radius: 5px; padding: 1px 6px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10.5px; white-space: nowrap; }
/* Event chips follow the panel's wire language: an event a hook is
   configured for carries a solid ink stroke; the rest of the dictionary
   stays dashed hairline, matching the empty states. */
.eh-chip.hot { border-color: var(--dsw-alias-label-primary); color: var(--dsw-alias-label-primary); background: transparent; }
.eh-chip.cold { border-style: dashed; border-color: var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary); background: transparent; }
.eh-chip.warn { color: var(--dsw-alias-state-warn-primary); border-color: var(--dsw-alias-state-warn-primary); background: transparent; }
.eh-meta { color: var(--dsw-alias-label-secondary); font-size: 11px; font-variant-numeric: tabular-nums; }
.eh-spacer { flex: 1; }
.eh-btn { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); border-radius: 6px; padding: 5px 10px; min-height: 24px; font-size: 11.5px; font-weight: 550; cursor: pointer; position: relative; transition: transform 160ms var(--eh-ease), box-shadow 160ms var(--eh-ease), border-color 160ms ease, background-color 160ms ease; }
.eh-btn:hover:not(:disabled) { border-color: var(--dsw-alias-brand-primary); }
.eh-btn:disabled { opacity: 0.55; cursor: default; }
/* Primary hover/active signature: halo in the button's own fill color + 1px
   lift + square-marker nudge. Motion only (transform/box-shadow/opacity) —
   the text color never changes. */
.eh-btn.primary { background: var(--dsw-alias-button-primary-fill); border-color: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); padding-right: 24px; }
.eh-btn.primary::after { content: ''; position: absolute; right: 10px; top: 50%; width: 4px; height: 4px; margin-top: -2px; background: currentColor; opacity: 0.8; transition: transform 160ms var(--eh-ease), opacity 160ms var(--eh-ease); }
.eh-btn.primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); border-color: var(--dsw-alias-button-primary-hover); transform: translateY(-1px); box-shadow: 0 0 0 1.5px var(--dsw-alias-button-primary-fill); }
.eh-btn.primary:hover:not(:disabled)::after { transform: translateX(2.5px); opacity: 1; }
.eh-btn.primary:active:not(:disabled) { transform: translateY(0.5px); box-shadow: 0 0 0 1.5px var(--dsw-alias-button-primary-fill); }
.eh-btn.primary:active:not(:disabled)::after { transform: translateX(0.5px); }
.eh-btn.primary:disabled { background: var(--dsw-alias-bg-layer-2); border-color: var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary); opacity: 1; }
.eh-btn.primary:disabled::after { display: none; }
/* Ghost hover: an underline sweeps in from the left — a transform-only cue
   paired with the primary button's motion response. */
.eh-btn.ghost { background: transparent; border-color: transparent; color: var(--dsw-alias-label-secondary); padding: 5px 6px; }
.eh-btn.ghost::after { content: ''; position: absolute; left: 6px; right: 6px; bottom: 3px; height: 1px; background: currentColor; opacity: 0.75; transform: scaleX(0); transform-origin: left center; transition: transform 180ms var(--eh-ease); }
.eh-btn.ghost:hover:not(:disabled) { color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-border-l2); }
.eh-btn.ghost:hover:not(:disabled)::after { transform: scaleX(1); }
.eh-btn:focus-visible, .eh-pill:focus-visible, .eh-link:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.eh-spin { width: 10px; height: 10px; border-radius: 50%; border: 1.5px solid var(--dsw-alias-border-l2); border-top-color: var(--dsw-alias-brand-primary); animation: eh-rotate 0.7s linear infinite; flex: none; }
/* Collapsibles: grid-template-rows 0fr→1fr height animation plus a delayed
   visibility flip so collapsed content is skipped by screen readers; every
   expansion in the panel shares one easing (--eh-ease) and 200ms duration. */
.eh-collapse { display: grid; grid-template-rows: 0fr; visibility: hidden; transition: grid-template-rows 200ms var(--eh-ease), visibility 0s linear 200ms; }
.eh-collapse.eh-collapse-open { grid-template-rows: 1fr; visibility: visible; transition: grid-template-rows 200ms var(--eh-ease), visibility 0s; }
.eh-collapse-inner { overflow: hidden; min-height: 0; opacity: 0; transition: opacity 200ms var(--eh-ease); }
.eh-collapse-open .eh-collapse-inner { opacity: 1; }
/* Code blocks never wrap mid-string: long payload lines scroll inside the
   block (thin hairline scrollbar) instead of breaking the page or the
   string. */
.eh-script { margin: 8px 0 0; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: var(--dsw-alias-bg-base); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; line-height: 1.5; white-space: pre; overflow-x: auto; color: var(--dsw-alias-label-secondary); scrollbar-width: thin; scrollbar-color: var(--dsw-alias-border-l2) transparent; }
.eh-script::-webkit-scrollbar { height: 5px; width: 5px; }
.eh-script::-webkit-scrollbar-thumb { background: var(--dsw-alias-border-l2); border-radius: 999px; }
.eh-result { margin-top: 7px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 11.5px; }
.eh-result .eh-verdict { font-weight: 700; letter-spacing: 0.04em; font-size: 10.5px; display: inline-block; transform-origin: left center; animation: eh-flash 180ms ease-out; }
.eh-result .eh-verdict.ok { color: var(--dsw-alias-state-success-primary); }
.eh-result .eh-verdict.fail { color: var(--dsw-alias-state-error-primary); }
.eh-result .eh-verdict.warn { color: var(--dsw-alias-state-warn-primary); }
.eh-result .eh-output { color: var(--dsw-alias-label-secondary); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10.5px; white-space: pre-wrap; word-break: break-word; width: 100%; margin: 2px 0 0; padding: 6px 8px; border-radius: 6px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); max-height: 140px; overflow-y: auto; }
/* One-shot 180ms flash when a send-test result lands next to the button. */
.eh-feedback-new { display: inline-block; transform-origin: left center; animation: eh-flash 180ms ease-out; }
.eh-timeline { display: flex; flex-direction: column; list-style: none; margin: 0; padding: 0; }
.eh-run { display: flex; align-items: center; gap: 8px; padding: 5px 0 5px 14px; border-left: 2px solid var(--dsw-alias-border-l1); position: relative; flex-wrap: wrap; }
.eh-run::before { content: ''; position: absolute; left: -4.5px; top: 11px; width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-state-success-primary); }
.eh-run.fail::before { background: var(--dsw-alias-state-error-primary); }
.eh-run.eh-run-new { animation: eh-land 220ms var(--eh-ease) backwards; }
.eh-run .eh-time { color: var(--dsw-alias-label-secondary); font-size: 10.5px; font-variant-numeric: tabular-nums; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.eh-run .eh-hookname { font-weight: 550; }
.eh-run .eh-duration { margin-left: auto; color: var(--dsw-alias-label-secondary); font-size: 10.5px; font-variant-numeric: tabular-nums; }
.eh-dict { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 14px; margin: 0; }
.eh-dictitem { min-width: 0; margin: 0; }
.eh-dictitem dt { margin: 0; }
.eh-dictitem dt .eh-chip { margin-bottom: 2px; }
.eh-dictitem dd { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 11px; }
.eh-note { margin: 0 0 10px; color: var(--dsw-alias-label-secondary); font-size: 11.5px; }
.eh-urlrow { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
.eh-url { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; padding: 4px 8px; overflow-x: auto; white-space: nowrap; }
.eh-label { color: var(--dsw-alias-label-secondary); font-size: 11px; flex: none; }
.eh-empty { border: 1px dashed var(--dsw-alias-border-l2); border-radius: 7px; padding: 10px 12px; color: var(--dsw-alias-label-secondary); font-size: 11.5px; }
.eh-error { display: flex; align-items: center; gap: 8px; border: 1px solid var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); border-radius: 7px; padding: 6px 10px; font-size: 11.5px; background: transparent; }
/* Inline service-failure bar: same error hairline as .eh-error, but it
   lives inside the phone section next to the send action. */
.eh-alert { display: flex; align-items: center; gap: 8px; border: 1px solid var(--dsw-alias-state-error-primary); border-radius: 7px; padding: 5px 6px 5px 10px; margin: 0 0 10px; font-size: 11.5px; color: var(--dsw-alias-state-error-primary); background: transparent; }
.eh-live { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.eh-sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; margin: -1px; padding: 0; }
/* Signal map — the panel's signature visual: one compact routing diagram.
   Seven event ticks fan into a junction; a trunk runs through the HOOKS
   node; a single link reaches the PHONE node. Pure token strokes, never
   literal colors. Two layouts share this one styling: the horizontal map
   (.eh-sig-h) above 480px, the vertical compact map (.eh-sig-v) at ≤480px.
   The thin run pulse is stroke-dashoffset only, fires once per new run
   (WAAPI, JS-guarded against prefers-reduced-motion), never loops; the
   static markup is inert and invisible until then. */
.eh-signal { padding: 10px 12px 8px; }
.eh-signal-scroll { overflow-x: auto; scrollbar-width: thin; scrollbar-color: var(--dsw-alias-border-l2) transparent; }
.eh-signal-scroll::-webkit-scrollbar { height: 5px; }
.eh-signal-scroll::-webkit-scrollbar-thumb { background: var(--dsw-alias-border-l2); border-radius: 999px; }
.eh-signal-scroll svg { display: block; width: 100%; height: auto; }
.eh-signal-scroll svg.eh-sig-v { display: none; }
.eh-signal text { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.eh-sig-node-on { fill: var(--dsw-alias-label-primary); }
.eh-sig-node-off { fill: none; stroke: var(--dsw-alias-border-l2); stroke-width: 1.8; stroke-dasharray: 1.6 1.4; animation: eh-sig-drift3 8s linear infinite; }
/* Event labels must read at 1x: 14.5 user units render ≈12 px on the
   desktop map (svg scales 0.83x), 10.5 renders ≈11 px on the vertical
   map (svg scales ≈1.08x). Monospace + 0.04em tracking, secondary/primary
   ink tokens only. */
.eh-sig-label-on { fill: var(--dsw-alias-label-primary); font-size: 10.5px; letter-spacing: 0.04em; }
.eh-sig-label-off { fill: var(--dsw-alias-label-secondary); font-size: 10.5px; letter-spacing: 0.04em; }
.eh-sig-h .eh-sig-label-on, .eh-sig-h .eh-sig-label-off { font-size: 14.5px; }
/* Wired events carry a secondary-stroke solid line; unwired ones stay
   dashed hairline — the same on/off language as the event chips. Widths
   are set so the fan reads at 1x: 1.6 user units ≈ 1.3 screen px on the
   desktop map. */
.eh-sig-line-on { fill: none; stroke: var(--dsw-alias-label-secondary); stroke-width: 2.8; opacity: 0.8; animation: eh-sig-breathe 9s linear infinite; }
.eh-sig-line-off { fill: none; stroke: var(--dsw-alias-label-secondary); stroke-width: 2.8; stroke-dasharray: 2.5 2.5; opacity: 0.45; animation: eh-sig-drift 8s linear infinite; }
.eh-sig-trunk { fill: none; stroke: var(--dsw-alias-label-secondary); stroke-width: 3; opacity: 0.8; animation: eh-sig-breathe 9s linear infinite; }
.eh-sig-trunk-off { fill: none; stroke: var(--dsw-alias-state-error-primary); stroke-width: 3; stroke-dasharray: 4 3; opacity: 0.8; animation: eh-sig-drift7 9s linear infinite; }
.eh-sig-junction { fill: var(--dsw-alias-border-l2); }
.eh-sig-box { fill: var(--dsw-alias-bg-layer-2); stroke: var(--dsw-alias-label-primary); stroke-width: 1.2; }
.eh-sig-box-off { fill: var(--dsw-alias-bg-layer-2); stroke: var(--dsw-alias-state-error-primary); stroke-width: 1.2; stroke-dasharray: 3.5 2.5; }
.eh-sig-cap { font-size: 10px; font-weight: 600; letter-spacing: 0.14em; fill: var(--dsw-alias-label-secondary); }
.eh-sig-count { font-size: 15px; font-weight: 650; font-variant-numeric: tabular-nums; fill: var(--dsw-alias-label-primary); }
.eh-sig-lat { font-size: 10.5px; font-variant-numeric: tabular-nums; fill: var(--dsw-alias-label-secondary); }
.eh-sig-off-text { font-size: 10px; fill: var(--dsw-alias-state-error-primary); }
.eh-signal-pulse { fill: none; stroke: var(--dsw-alias-label-primary); stroke-width: 1.3; opacity: 0.85; }
/* Idle breathing, tuned so the signature reads at 1x (and moves enough
   pixels between two frames ~1s apart to be unmistakable): solid online
   wires breathe opacity 0.75↔0.9 while dashed wires march
   stroke-dashoffset. Every per-cycle displacement is an exact multiple
   of its dash pattern's period (60 = 12×5 for the 2.5/2.5 event lines,
   21 = 3×7 for the 4/3 offline link, 12 = 4×3 for the 1.6/1.4 event
   ticks) so each loop wraps seamlessly. The march speeds are the calmest
   that still displace a half period modulo the pattern over ANY 1s
   window (7.5 mod 5 = 2.5, 1.5 mod 3 = 1.5): the frame-to-frame pixel
   difference is then phase-independent — every 1s pair of frames shows
   the maximum dash shift, which is what makes the idle state verifiably
   alive instead of depending on capture luck. Unconfigured fan lines keep
   the secondary ink at 0.45 opacity — the dash pattern plus the halved
   ink is what separates them from configured solid wires, and the
   brighter ink keeps the marching edge pixels well above the visibility
   floor. Frozen completely under prefers-reduced-motion. */
@keyframes eh-sig-breathe {
  0% { opacity: 0.75; }
  50% { opacity: 0.9; }
  100% { opacity: 0.75; }
}
@keyframes eh-sig-drift {
  from { stroke-dashoffset: 0; }
  to { stroke-dashoffset: 60; }
}
@keyframes eh-sig-drift7 {
  from { stroke-dashoffset: 0; }
  to { stroke-dashoffset: 21; }
}
@keyframes eh-sig-drift3 {
  from { stroke-dashoffset: 0; }
  to { stroke-dashoffset: 12; }
}
@keyframes eh-rise { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
@keyframes eh-pulse { 0% { opacity: 0.9; transform: scale(0.6); } 70% { opacity: 0; transform: scale(1.6); } 100% { opacity: 0; transform: scale(1.6); } }
@keyframes eh-rotate { to { transform: rotate(360deg); } }
@keyframes eh-land { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: translateY(0); } }
@keyframes eh-flash { from { opacity: 0.35; transform: scale(0.92); } to { opacity: 1; transform: scale(1); } }
@keyframes eh-kpi-in { from { opacity: 0; transform: translateY(5px); } }
@media (prefers-reduced-motion: reduce) {
  .eh-sec { animation: none; }
  .eh-dot.on::after { animation: none; opacity: 0; }
  .eh-spin { animation-duration: 1.6s; }
  .eh-btn, .eh-pill, .eh-dot, .eh-collapse, .eh-collapse-inner, .eh-btn.primary::after, .eh-btn.ghost::after { transition: none; }
  /* The signal-map pulse is WAAPI-driven; its JS guard checks
     prefers-reduced-motion before animating, so nothing loops here. */
  .eh-run.eh-run-new, .eh-result .eh-verdict, .eh-feedback-new, .eh-kpi-in { animation: none; }
  /* Idle wire breathing is motion too — fully static under reduce. */
  .eh-sig-line-on, .eh-sig-line-off, .eh-sig-trunk, .eh-sig-trunk-off, .eh-sig-node-off { animation: none; }
}
/* ≤480px: KPI numerals drop one step but stay 2×2 display-scale, the
   signal map swaps to its vertical compact layout (ticks → HOOKS → PHONE
   all visible, no horizontal scroll), hook rows become cards (name / tags
   / actions on their own lines), dictionary goes single column, code font
   drops one step, bottom padding tightens. */
@media (max-width: 480px) {
  .eh-root { padding-bottom: 8px; }
  .eh-overview { gap: 10px 10px; }
  .eh-stat b { font-size: 32px; }
  .eh-stat-wide b { font-size: 11.5px; }
  .eh-signal-scroll svg.eh-sig-h { display: none; }
  .eh-signal-scroll svg.eh-sig-v { display: block; }
  .eh-list > .eh-hook { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 10px; background: var(--dsw-alias-bg-layer-2); }
  .eh-list > .eh-hook:first-child { padding-top: 10px; }
  .eh-list > .eh-hook:last-child { padding-bottom: 10px; }
  .eh-list > .eh-hook + .eh-hook { margin-top: 8px; }
  .eh-hookrow { flex-direction: column; align-items: stretch; gap: 6px; }
  .eh-spacer { display: none; }
  .eh-hookactions { justify-content: flex-end; }
  .eh-dict { grid-template-columns: minmax(0, 1fr); }
  .eh-script { font-size: 10px; }
}
`

    // ------------------------------------------------------------------
    // Transport: same-origin owner-only routes; cookies ride along.
    // ------------------------------------------------------------------
    async function api(path, init) {
      const response = await fetch(API + path, {
        credentials: 'same-origin',
        cache: 'no-store',
        ...init,
        headers: { accept: 'application/json', ...(init && init.body ? { 'Content-Type': 'application/json' } : {}), ...(init && init.headers ? init.headers : {}) },
      })
      let data = null
      try {
        data = await response.json()
      } catch {
        data = null
      }
      if (!response.ok || data === null || data.ok !== true) {
        throw new Error((data && data.error) || `HTTP ${response.status}`)
      }
      return data
    }

    function formatMs(ms) {
      const value = Number(ms)
      if (!Number.isFinite(value)) return '—'
      return value >= 10_000 ? `${(value / 1000).toFixed(1)} s` : `${Math.round(value)} ms`
    }

    function formatTime(iso) {
      const date = new Date(iso)
      if (Number.isNaN(date.getTime())) return ''
      return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    }

    // ------------------------------------------------------------------
    // Components (no Harness Client packages required — all inline).
    // ------------------------------------------------------------------
    function Spinner() {
      return h('span', { className: 'eh-spin', 'aria-hidden': true })
    }

    function Chip({ children, tone, warn }) {
      const classes = ['eh-chip']
      if (tone) classes.push(tone)
      if (warn) classes.push('warn')
      return h('span', { className: classes.join(' ') }, children)
    }

    function StatusPill({ service, t, onRetry }) {
      const online = Boolean(service && service.online)
      const label = online ? t('online') : t('offline')
      const latency = online && service.latencyMs !== null && service.latencyMs !== undefined
        ? t('latency', { ms: Math.round(service.latencyMs) })
        : null
      return h(
        'button',
        {
          type: 'button',
          className: online ? 'eh-pill' : 'eh-pill eh-pill-off',
          onClick: onRetry,
          title: service ? service.url : '',
          // Accessible name must contain ALL visible text (label + latency),
          // otherwise axe reports label-content-name-mismatch when online.
          'aria-label': [label, latency, service && service.url].filter(Boolean).join(' '),
        },
        h('span', { className: online ? 'eh-dot on' : 'eh-dot bad', 'aria-hidden': true }),
        h('span', null, label),
        latency ? h('span', { className: 'eh-latency' }, latency) : null,
      )
    }

    // Runs that appeared since the previous render. The first observation
    // (the panel mounts with data already loaded) treats everything as
    // settled, so nothing bounces or pulses on first paint.
    function useFreshRuns(runs) {
      const seen = useRef(null)
      if (seen.current === null) {
        seen.current = new Set(runs.map(run => run.id))
        return []
      }
      const fresh = runs.filter(run => !seen.current.has(run.id))
      seen.current = new Set(runs.map(run => run.id))
      return fresh
    }

    // Display bound for the KPI "Runs" cell; mirrors the server-side ring
    // buffer (index.js RECENT_LIMIT).
    const RECENT_CAP = 50

    // Stable DOM ids for aria-controls targets; hook names and run ids can
    // contain characters that are not id-safe.
    function safeDomId(prefix, value) {
      return prefix + String(value).replace(/[^A-Za-z0-9_-]+/g, '-')
    }

    function Overview({ status, t, placeholder = false }) {
      const config = status && status.config ? status.config : null
      const hooks = config ? config.hooks : []
      const events = new Set()
      for (const hook of hooks) for (const event of hook.events) events.add(event)
      const recent = status && status.recent ? status.recent : []
      const okCount = recent.filter(run => run.ok).length
      const pct = recent.length === 0 ? null : Math.round((okCount / recent.length) * 100)
      const interpreters = config ? config.interpreters : null
      const interpText = interpreters ? `${interpreters.python} · ${interpreters.shell}` : '—'
      // One display numeral + one small label per cell. Placeholder mode
      // keeps the exact grid geometry while the first fetch is in flight.
      const values = placeholder
        ? ['—', '—', '—', '—', '—']
        : [String(hooks.length), String(recent.length), String(events.size), pct === null ? '—' : `${pct}%`, interpText]
      // Numerals that changed since the previous render get a one-shot
      // 180ms slide; the remount key restarts it on every later change.
      const prev = useRef(null)
      if (prev.current === null) prev.current = values
      const changed = values.map((value, index) => prev.current[index] !== value)
      prev.current = values
      const cell = (index, value, label, wide) => h(
        'div',
        { className: wide ? 'eh-stat eh-stat-wide' : 'eh-stat' },
        h('b', { key: value, className: changed[index] ? 'eh-kpi-in' : undefined }, value),
        wide && !placeholder && interpreters ? h('span', { className: 'eh-hint' }, t('interpreterHint')) : null,
        h('span', null, label))
      return h(
        'section',
        { className: 'eh-sec', 'aria-labelledby': 'eh-overview-title' },
        h('h3', { id: 'eh-overview-title', className: 'eh-heading' }, t('overviewLabel')),
        h(
          'div',
          { className: 'eh-overview', 'aria-describedby': 'eh-overview-title' },
          cell(0, values[0], t('hooksHeading')),
          cell(1, values[1], t('runsStat', { n: RECENT_CAP })),
          cell(2, values[2], t('eventsStat', { n: EVENT_NAMES.length })),
          cell(3, values[3], t('successStat')),
          cell(4, values[4], t('interpretersLabel'), true),
        ),
      )
    }

    // The signature visual: a compact routing diagram from the seven event
    // ticks, through the HOOKS node, to the PHONE node. Two SVG layouts
    // render from the same builders so they can never drift semantically —
    // the horizontal map above 480px, a vertical compact map at ≤480px where
    // every node stays on the first screen without horizontal scrolling.
    // Both SVGs are aria-hidden — one sr-only figcaption carries the same
    // state for assistive tech, so nothing is read twice. When a new run
    // lands, a thin ink pulse sweeps the route that run took once in
    // whichever layout is displayed (stroke-dashoffset only, 340ms, never
    // looping, never under prefers-reduced-motion). Between runs the wires
    // idle-breathe via CSS (dashed lines march dashoffset, solid online
    // wires breathe opacity), frozen under reduced motion.
    function SignalMap({ status, t }) {
      const config = status && status.config ? status.config : null
      const hooks = config ? config.hooks : []
      const events = new Set()
      for (const hook of hooks) for (const event of hook.events) events.add(event)
      const recent = status && Array.isArray(status.recent) ? status.recent : []
      const freshRuns = useFreshRuns(recent)
      const pulse = freshRuns.length > 0 ? freshRuns[freshRuns.length - 1] : null
      const figRef = useRef(null)

      useEffect(() => {
        if (!pulse) return undefined
        const fig = figRef.current
        if (!fig) return undefined
        if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined
        // Animate the pulse path of whichever layout is currently displayed;
        // the hidden variant measures zero and is skipped.
        const animations = []
        for (const path of fig.querySelectorAll('.eh-signal-pulse')) {
          if (typeof path.animate !== 'function') continue
          const box = path.getBoundingClientRect()
          if (!box.width && !box.height) continue
          let length = 0
          try {
            length = path.getTotalLength()
          } catch {
            continue
          }
          if (!length) continue
          animations.push(path.animate(
            [{ strokeDashoffset: 26 }, { strokeDashoffset: -(length + 26) }],
            { duration: 340, easing: 'cubic-bezier(0.22, 0.75, 0.25, 1)' },
          ))
        }
        return () => animations.forEach(animation => animation.cancel())
      }, [pulse && pulse.id])

      const service = status && status.service ? status.service : null
      const online = Boolean(service && service.online)
      const latency = online && service.latencyMs !== null && service.latencyMs !== undefined
        ? Math.round(service.latencyMs)
        : null
      const params = { hooks: hooks.length, events: events.size, total: EVENT_NAMES.length }
      const caption = online
        ? (latency !== null ? t('signalOnline', { ...params, ms: latency }) : t('signalOnlinePlain', params))
        : t('signalOffline', params)

      const pulseIndex = pulse ? EVENT_NAMES.indexOf(pulse.event) : -1
      const phoneTitle = online
        ? (latency !== null ? t('phoneTitleOnline', { ms: latency }) : t('phoneTitleOnlinePlain'))
        : t('phoneTitleOffline')

      // Shared builders: identical ticks / node bodies in both layouts,
      // parameterised only by geometry.
      const eventTicks = (geo, wire) => EVENT_NAMES.map((event, index) => {
        const y = geo.rows[index]
        const live = events.has(event)
        return h(
          'g',
          { key: event },
          h('title', null, t(live ? 'evConfigured' : 'evUnconfigured', { event })),
          h('rect', { x: geo.tickX, y: y - 3, width: 6, height: 6, rx: 1, className: live ? 'eh-sig-node-on' : 'eh-sig-node-off' }),
          h('text', { x: geo.labelX, y: y + 3.2, className: live ? 'eh-sig-label-on' : 'eh-sig-label-off' }, event),
          h('path', { d: wire(y), className: live ? 'eh-sig-line-on' : 'eh-sig-line-off' }),
        )
      })
      const nodeBox = (geo, key, node, title) => h(
        'g',
        { key },
        h('title', null, title),
        h('rect', { x: node.x, y: node.y, width: node.w, height: node.h, rx: 8, className: 'eh-sig-box' }),
        h('text', { x: node.x + node.w / 2, y: node.y + geo.capDy, textAnchor: 'middle', className: 'eh-sig-cap' }, key),
      )

      const horizontalWire = y => `M ${SIG.lineX} ${y} C ${SIG.lineX + 10} ${y}, ${SIG.lineX + 18} ${SIG.midY}, ${SIG.junctionX} ${SIG.midY}`
      const verticalWire = y => `M ${SIGV.wireX} ${y} C ${SIGV.wireX + 12} ${y}, ${SIGV.wireX + 20} ${SIGV.junctionY}, ${SIGV.junctionX} ${SIGV.junctionY}`
      const horizontalPulse = pulseIndex >= 0
        ? `M ${SIG.lineX} ${SIG.rows[pulseIndex]} C ${SIG.lineX + 10} ${SIG.rows[pulseIndex]}, ${SIG.lineX + 18} ${SIG.midY}, ${SIG.junctionX} ${SIG.midY} L ${SIG.phone.x} ${SIG.midY}`
        : `M ${SIG.junctionX} ${SIG.midY} L ${SIG.phone.x} ${SIG.midY}`
      const verticalPulse = pulseIndex >= 0
        ? `M ${SIGV.wireX} ${SIGV.rows[pulseIndex]} C ${SIGV.wireX + 12} ${SIGV.rows[pulseIndex]}, ${SIGV.wireX + 20} ${SIGV.junctionY}, ${SIGV.junctionX} ${SIGV.junctionY} L ${SIGV.junctionX} ${SIGV.endY}`
        : `M ${SIGV.junctionX} ${SIGV.junctionY} L ${SIGV.junctionX} ${SIGV.endY}`

      return h(
        'figure',
        { className: 'eh-sec eh-signal', ref: figRef, style: { animationDelay: '22ms' } },
        h(
          'div',
          { className: 'eh-signal-scroll' },
          h(
            'svg',
            { className: 'eh-sig-h', viewBox: '0 0 545 114', 'aria-hidden': true, focusable: 'false' },
            eventTicks(SIG, horizontalWire),
            h('path', { d: `M ${SIG.junctionX} ${SIG.midY} L ${SIG.hooks.x} ${SIG.midY}`, className: 'eh-sig-trunk' }),
            h('path', {
              d: horizontalPulse,
              className: 'eh-signal-pulse',
              strokeDasharray: '26 4000',
              strokeDashoffset: 26,
            }),
            h('circle', { cx: SIG.junctionX, cy: SIG.midY, r: 2, className: 'eh-sig-junction' }),
            nodeBox(SIG, 'HOOKS', SIG.hooks, t('hooksNodeTitle', { n: hooks.length })),
            h('text', { x: SIG.hooks.x + SIG.hooks.w / 2, y: SIG.hooks.y + SIG.countDy, textAnchor: 'middle', className: 'eh-sig-count' }, String(hooks.length)),
            h(
              'g',
              null,
              h('title', null, phoneTitle),
              h('path', {
                d: `M ${SIG.hooks.x + SIG.hooks.w} ${SIG.midY} L ${SIG.phone.x} ${SIG.midY}`,
                className: online ? 'eh-sig-trunk' : 'eh-sig-trunk-off',
              }),
              h('rect', { x: SIG.phone.x, y: SIG.phone.y, width: SIG.phone.w, height: SIG.phone.h, rx: 8, className: online ? 'eh-sig-box' : 'eh-sig-box-off' }),
              h('text', { x: SIG.phone.x + SIG.phone.w / 2, y: SIG.phone.y + SIG.capDy, textAnchor: 'middle', className: 'eh-sig-cap' }, 'PHONE'),
              online
                ? h('text', { x: SIG.phone.x + SIG.phone.w / 2, y: SIG.phone.y + SIG.countDy, textAnchor: 'middle', className: 'eh-sig-lat' }, latency !== null ? t('latency', { ms: latency }) : t('online'))
                : h('text', { x: SIG.phone.x + SIG.phone.w / 2, y: SIG.phone.y + SIG.countDy, textAnchor: 'middle', className: 'eh-sig-off-text' }, t('offline')),
            ),
          ),
          h(
            'svg',
            { className: 'eh-sig-v', viewBox: '0 0 230 246', 'aria-hidden': true, focusable: 'false' },
            eventTicks(SIGV, verticalWire),
            h('path', { d: `M ${SIGV.junctionX} ${SIGV.junctionY} L ${SIGV.hooks.x + SIGV.hooks.w / 2} ${SIGV.hooks.y}`, className: 'eh-sig-trunk' }),
            h('path', {
              d: verticalPulse,
              className: 'eh-signal-pulse',
              strokeDasharray: '26 4000',
              strokeDashoffset: 26,
            }),
            h('circle', { cx: SIGV.junctionX, cy: SIGV.junctionY, r: 2, className: 'eh-sig-junction' }),
            nodeBox(SIGV, 'HOOKS', SIGV.hooks, t('hooksNodeTitle', { n: hooks.length })),
            h('text', { x: SIGV.hooks.x + SIGV.hooks.w / 2, y: SIGV.hooks.y + SIGV.countDy, textAnchor: 'middle', className: 'eh-sig-count' }, String(hooks.length)),
            h(
              'g',
              null,
              h('title', null, phoneTitle),
              h('path', {
                d: `M ${SIGV.junctionX} ${SIGV.hooks.y + SIGV.hooks.h} L ${SIGV.junctionX} ${SIGV.phone.y}`,
                className: online ? 'eh-sig-trunk' : 'eh-sig-trunk-off',
              }),
              h('rect', { x: SIGV.phone.x, y: SIGV.phone.y, width: SIGV.phone.w, height: SIGV.phone.h, rx: 8, className: online ? 'eh-sig-box' : 'eh-sig-box-off' }),
              h('text', { x: SIGV.phone.x + SIGV.phone.w / 2, y: SIGV.phone.y + SIGV.capDy, textAnchor: 'middle', className: 'eh-sig-cap' }, 'PHONE'),
              online
                ? h('text', { x: SIGV.phone.x + SIGV.phone.w / 2, y: SIGV.phone.y + SIGV.countDy, textAnchor: 'middle', className: 'eh-sig-lat' }, latency !== null ? t('latency', { ms: latency }) : t('online'))
                : h('text', { x: SIGV.phone.x + SIGV.phone.w / 2, y: SIGV.phone.y + SIGV.countDy, textAnchor: 'middle', className: 'eh-sig-off-text' }, t('offline')),
            ),
          ),
        ),
        h('figcaption', { className: 'eh-sr-only' }, caption),
      )
    }

    function HookRow({ hook, t, onRan }) {
      const [open, setOpen] = useState(false)
      const [testState, setTestState] = useState(null)
      const running = testState !== null && testState.phase === 'running'
      const scriptId = safeDomId('eh-script-', hook.name)

      const run = async () => {
        setTestState({ phase: 'running' })
        try {
          const data = await api('/test', { method: 'POST', body: JSON.stringify({ hook: hook.name }) })
          setTestState({ phase: 'done', run: data.run })
        } catch (error) {
          setTestState({ phase: 'done', error: String((error && error.message) || error) })
        }
        // The run landed in the ring buffer: pull the fresh snapshot so the
        // timeline and success rate update without waiting for the poll.
        if (onRan) onRan()
      }

      const verdict = (() => {
        if (testState === null) return null
        if (testState.phase === 'running') return h('div', { className: 'eh-result' }, h('span', { className: 'eh-meta' }, t('running')))
        if (testState.error) {
          return h('div', { className: 'eh-result' },
            h('span', { className: 'eh-verdict fail' }, t('resultFail')),
            h('span', { className: 'eh-meta' }, testState.error))
        }
        const run = testState.run
        const kind = run.timedOut ? 'warn' : run.ok ? 'ok' : 'fail'
        const verdictText = run.timedOut ? t('resultTimeout') : run.ok ? t('resultOk') : t('resultFail')
        const details = [
          run.code !== null && run.code !== undefined ? t('exitLabel', { code: run.code }) : null,
          run.signal ? t('signalLabel', { signal: run.signal }) : null,
          formatMs(run.durationMs),
        ].filter(Boolean).join(' · ')
        const output = [run.stdoutTail, run.stderrTail].filter(part => part && part.trim() !== '').join('\n')
        return h('div', { className: 'eh-result' },
          h('span', { className: `eh-verdict ${kind}` }, verdictText),
          h('span', { className: 'eh-meta' }, details),
          output ? h('pre', { className: 'eh-output' }, output.trimEnd()) : null)
      })()

      const announcement = (() => {
        if (testState === null || testState.phase !== 'done') return ''
        if (testState.error) return `${hook.name}: ${testState.error}`
        return `${hook.name}: ${testState.run.timedOut ? t('resultTimeout') : testState.run.ok ? t('resultOk') : t('resultFail')}`
      })()

      return h(
        'li',
        { className: 'eh-hook' },
        h(
          'div',
          { className: 'eh-hookrow' },
          h('span', { className: 'eh-hookname' }, hook.name),
          h('span', { className: 'eh-hooktags' },
            hook.events.map(event => h(Chip, { key: event, tone: 'hot' }, event)),
            hook.enabled ? null : h(Chip, { warn: true }, t('disabledTag'))),
          h('span', { className: 'eh-meta' }, `${hook.runtime} · ${t('timeoutLabel', { ms: hook.timeoutMs })}`),
          h('span', { className: 'eh-spacer' }),
          h('span', { className: 'eh-hookactions' },
            hook.scriptPreview ? h(
              'button',
              {
                type: 'button',
                className: 'eh-btn ghost',
                onClick: () => setOpen(!open),
                'aria-expanded': open,
                'aria-controls': scriptId,
              },
              open ? t('hideScript') : t('showScript'),
            ) : null,
            h(
              'button',
              { type: 'button', className: 'eh-btn', onClick: run, disabled: running },
              running ? h(Spinner) : null,
              running ? t('running') : t('runTest'),
            )),
        ),
        // Always mounted so the 0fr→1fr collapse can animate; visibility is
        // gated while collapsed so screen readers skip the hidden script.
        hook.scriptPreview
          ? h('div', { id: scriptId, className: open ? 'eh-collapse eh-collapse-open' : 'eh-collapse' },
            h('div', { className: 'eh-collapse-inner' },
              h('pre', { className: 'eh-script' }, hook.scriptPreview)))
          : null,
        verdict,
        h('span', { className: 'eh-live', role: 'status', 'aria-live': 'polite' }, announcement),
      )
    }

    function HooksSection({ status, t, onRan }) {
      const hooks = status && status.config ? status.config.hooks : []
      return h(
        'section',
        { className: 'eh-sec', 'aria-labelledby': 'eh-sec-hooks', style: { animationDelay: '45ms' } },
        h('h3', { id: 'eh-sec-hooks', className: 'eh-heading' },
          t('hooksHeading'),
          h('span', { className: 'eh-count' }, t('hooksCount', { n: hooks.length }))),
        hooks.length === 0
          ? h('div', { className: 'eh-empty' }, t('hooksEmpty'))
          : h('ul', { className: 'eh-list' },
            hooks.map(hook => h(HookRow, { key: hook.name, hook, t, onRan }))),
      )
    }

    function RecentSection({ status, t }) {
      const [openIds, setOpenIds] = useState(() => new Set())
      const recent = status && Array.isArray(status.recent) ? status.recent : []
      // The empty-state copy must only name controls that exist: the Run
      // test button only renders on configured hooks, so with zero hooks the
      // text points at the example-hook copy entry instead.
      const hookCount = status && status.config && Array.isArray(status.config.hooks)
        ? status.config.hooks.length
        : 0
      const newestFirst = [...recent].reverse()
      // Runs that appeared since the previous render land with a one-shot
      // animation; the first paint treats every existing run as already
      // settled so the panel does not bounce on load.
      const freshIds = useFreshRuns(recent).map(run => run.id)
      const toggle = id => {
        setOpenIds(previous => {
          const next = new Set(previous)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }
      return h(
        'section',
        { className: 'eh-sec', 'aria-labelledby': 'eh-sec-recent', style: { animationDelay: '90ms' } },
        h('h3', { id: 'eh-sec-recent', className: 'eh-heading' },
          t('recentHeading'),
          h('span', { className: 'eh-count' }, t('runsLabel', { n: recent.length }))),
        newestFirst.length === 0
          ? h('div', { className: 'eh-empty' }, t(hookCount === 0 ? 'recentEmptyNoHooks' : 'recentEmptyWithHooks'))
          : h(
            'ul',
            { className: 'eh-timeline' },
            newestFirst.map(run => {
              const expanded = openIds.has(run.id)
              const outputId = safeDomId('eh-out-', run.id)
              const output = [run.stdoutTail, run.stderrTail].filter(part => part && part.trim() !== '').join('\n')
              return h(
                'li',
                {
                  key: run.id,
                  className:
                    (run.ok ? 'eh-run' : 'eh-run fail') +
                    (freshIds.includes(run.id) ? ' eh-run-new' : ''),
                },
                h('span', { className: 'eh-time' }, formatTime(run.time)),
                h(Chip, null, run.event),
                h('span', { className: 'eh-hookname' }, run.hook),
                output
                  ? h(
                    'button',
                    { type: 'button', className: 'eh-btn ghost', onClick: () => toggle(run.id), 'aria-expanded': expanded, 'aria-controls': outputId },
                    expanded ? t('hideOutput') : t('showOutput'),
                  )
                  : null,
                h('span', { className: 'eh-duration' }, formatMs(run.durationMs)),
                // Always mounted when output exists so the collapse can
                // animate height; closed state is visibility-hidden for AT.
                output
                  ? h('div', { id: outputId, className: expanded ? 'eh-collapse eh-collapse-open' : 'eh-collapse' },
                    h('div', { className: 'eh-collapse-inner' },
                      h('pre', { className: 'eh-output' }, output.trimEnd())))
                  : null,
              )
            }),
          ),
      )
    }

    function DictionarySection({ status, t }) {
      // Chips follow the wire language: events a hook is configured for get
      // the solid ink stroke; the rest stay dashed hairline.
      const config = status && status.config ? status.config : null
      const hooks = config ? config.hooks : []
      const configured = new Set()
      for (const hook of hooks) for (const event of hook.events) configured.add(event)
      return h(
        'section',
        { className: 'eh-sec', 'aria-labelledby': 'eh-sec-dict', style: { animationDelay: '135ms' } },
        h('h3', { id: 'eh-sec-dict', className: 'eh-heading' }, t('dictionaryHeading')),
        h(
          'dl',
          { className: 'eh-dict' },
          EVENT_NAMES.map(event => h(
            'div',
            { key: event, className: 'eh-dictitem' },
            h('dt', null, h(Chip, { tone: configured.has(event) ? 'hot' : 'cold' }, event)),
            h('dd', null, t(`ev.${event}`)),
          )),
        ),
      )
    }

    function sampleHookScript(serviceUrl) {
      return [
        'hooks:',
        '  - name: phone-notify',
        '    events: [turn-complete, needs-input]',
        '    runtime: shell',
        '    timeoutMs: 5000',
        '    script: |',
        `      curl -sS -m 5 -X POST ${serviceUrl}/send \\`,
        "        -H 'Content-Type: application/json' \\",
        '        -d "{\\"title\\":\\"DSH ${DSH_EVENT}\\",\\"content\\":\\"${DSH_SUMMARY}\\"}"',
      ].join('\n')
    }

    function PhoneSection({ status, t, onRetry }) {
      const [notifyState, setNotifyState] = useState(null)
      const [copied, setCopied] = useState(false)
      const serviceUrl = (status && status.config && status.config.service && status.config.service.url) || DEFAULT_SERVICE_URL
      const sample = sampleHookScript(serviceUrl)
      const service = status && status.service ? status.service : null
      // Offline is a first-class state, not an error overlay: the pill goes
      // dashed, an inline alert bar offers retry, and the send button stays
      // natively disabled with an explanation next to it.
      const offline = !(service && service.online)

      const send = async () => {
        setNotifyState({ phase: 'sending' })
        try {
          const data = await api('/notify', { method: 'POST', body: '{}' })
          setNotifyState({ phase: 'done', delivered: data.delivered })
        } catch (error) {
          setNotifyState({ phase: 'done', error: String((error && error.message) || error) })
        }
      }

      const copy = async () => {
        let ok = false
        try {
          await navigator.clipboard.writeText(sample)
          ok = true
        } catch {
          // Fallback for contexts without the async clipboard API.
          try {
            const area = document.createElement('textarea')
            area.value = sample
            area.setAttribute('readonly', '')
            area.style.position = 'fixed'
            area.style.opacity = '0'
            document.body.appendChild(area)
            area.select()
            ok = document.execCommand('copy')
            area.remove()
          } catch {
            ok = false
          }
        }
        if (ok) {
          setCopied(true)
          setTimeout(() => setCopied(false), 1_600)
        }
      }

      const feedback = (() => {
        if (notifyState === null) {
          return offline ? h('span', { className: 'eh-meta' }, t('sendOfflineNote')) : null
        }
        if (notifyState.phase === 'sending') {
          return h('span', { className: 'eh-meta' },
            h(Spinner), ' ', t('sending'))
        }
        if (notifyState.error) {
          return h('div', { className: 'eh-result' },
            h('span', { className: 'eh-verdict fail' }, t('serviceUnreachable')),
            h('span', { className: 'eh-meta' }, notifyState.error))
        }
        if (notifyState.delivered === 0) {
          return h('span', { className: 'eh-meta eh-feedback-new' }, t('sentNone'))
        }
        return h('span', { className: 'eh-meta eh-feedback-new' }, t('sentTo', { n: notifyState.delivered }))
      })()

      return h(
        'section',
        { className: 'eh-sec', 'aria-labelledby': 'eh-sec-phone', style: { animationDelay: '180ms' } },
        h('h3', { id: 'eh-sec-phone', className: 'eh-heading' }, t('phoneHeading')),
        h('p', { className: 'eh-note' }, t('phoneNote')),
        offline
          ? h(
            'div',
            { className: 'eh-alert', role: 'alert' },
            h('span', null, t('serviceBarOffline')),
            h('span', { className: 'eh-spacer' }),
            h('button', { type: 'button', className: 'eh-btn', onClick: onRetry }, t('retry')),
          )
          : null,
        h(
          'div',
          { className: 'eh-urlrow' },
          h('span', { className: 'eh-label' }, t('serviceUrlLabel')),
          h('code', { className: 'eh-url' }, serviceUrl),
        ),
        // Sub-heading inside the phone section: h4 keeps the panel's
        // h2 (title) → h3 (sections) → h4 (sub-sections) hierarchy intact.
        h(
          'h4',
          { className: 'eh-heading', style: { marginBottom: 6 } },
          t('sampleHeading'),
          h(
            'button',
            { type: 'button', className: 'eh-btn ghost', onClick: copy },
            copied ? t('copied') : t('copy'),
          ),
        ),
        h('pre', { className: 'eh-script' }, sample),
        h(
          'div',
          { className: 'eh-result', style: { marginTop: 10 } },
          h(
            'button',
            {
              type: 'button',
              className: 'eh-btn primary',
              onClick: send,
              disabled: offline || (notifyState !== null && notifyState.phase === 'sending'),
            },
            notifyState !== null && notifyState.phase === 'sending' ? h(Spinner) : null,
            notifyState !== null && notifyState.phase === 'sending' ? t('sending') : t('sendTest'),
          ),
          feedback,
          h('span', { className: 'eh-live', role: 'status', 'aria-live': 'polite' },
            notifyState !== null && notifyState.phase === 'done'
              ? (notifyState.error ? t('sendFailed') : (notifyState.delivered === 0 ? t('sentNone') : t('sentTo', { n: notifyState.delivered })))
              : ''),
        ),
      )
    }

    // The settings section: built per namespace translate so it closes over
    // `t` (bound once in apply).
    function makeSection(t) {
      function Section() {
        const [state, setState] = useState({ status: null, error: '', checking: false })
        const mounted = useRef(true)
        useEffect(() => () => { mounted.current = false }, [])

        const refresh = useCallback(async () => {
          setState(previous => ({ ...previous, checking: true }))
          try {
            const data = await api('/status')
            if (!mounted.current) return
            setState({ status: data, error: '', checking: false })
          } catch (error) {
            if (!mounted.current) return
            setState(previous => ({
              ...previous,
              error: String((error && error.message) || error),
              checking: false,
            }))
          }
        }, [])

        useEffect(() => {
          refresh()
          const timer = setInterval(refresh, 10_000)
          return () => clearInterval(timer)
        }, [refresh])

        const status = state.status
        const service = status ? status.service : null

        // sr-only live summary: the first thing a screen reader announces —
        // configuration size, service state and recent-run count in one
        // line, refreshed with every poll.
        const summary = !status
          ? t('statusSummaryLoading')
          : (() => {
            const cfg = status.config
            const hooks = cfg && Array.isArray(cfg.hooks) ? cfg.hooks : []
            const events = new Set()
            for (const hook of hooks) for (const event of hook.events) events.add(event)
            const recentRuns = Array.isArray(status.recent) ? status.recent : []
            const online = Boolean(service && service.online)
            const latency = online && service.latencyMs !== null && service.latencyMs !== undefined
              ? t('statusLatency', { ms: Math.round(service.latencyMs) })
              : ''
            return t('statusSummaryHead', { hooks: hooks.length, events: events.size, total: EVENT_NAMES.length })
              + (online ? t('online') : t('offline'))
              + latency
              + t('statusSummaryRuns', { n: recentRuns.length })
          })()

        return h(
          'div',
          { className: 'eh-root' },
          h('p', { className: 'eh-sr-only', role: 'status', 'aria-live': 'polite' }, summary),
          h(
            'section',
            { className: 'eh-sec eh-head', 'aria-labelledby': 'eh-panel-title' },
            h('div', null,
              h('h2', { id: 'eh-panel-title', className: 'eh-title' }, t('title')),
              h('p', { className: 'eh-tagline' }, t('tagline'))),
            h(StatusPill, {
              service,
              t,
              onRetry: refresh,
            }),
          ),
          state.error && status === null
            ? h('div', { className: 'eh-error', role: 'alert' },
              h('span', null, t('loadFailed')),
              h('span', { className: 'eh-meta' }, state.error),
              h('span', { className: 'eh-spacer' }),
              h('button', { type: 'button', className: 'eh-btn', onClick: refresh }, t('retry')))
            : status
              ? h(React.Fragment, null,
                h(Overview, { status, t }),
                h(SignalMap, { status, t }),
                h(HooksSection, { status, t, onRan: refresh }),
                h(RecentSection, { status, t }),
                h(DictionarySection, { status, t }),
                h(PhoneSection, { status, t, onRetry: refresh }))
              : h(React.Fragment, null,
                // First paint: the KPI grid and section shells render right
                // away with placeholder numerals, so the fetch swap keeps the
                // same geometry (no skeleton-to-content layout jump).
                h(Overview, { status: null, t, placeholder: true }),
                h('section', { className: 'eh-sec', 'aria-labelledby': 'eh-sec-hooks', style: { animationDelay: '45ms' } },
                  h('h3', { id: 'eh-sec-hooks', className: 'eh-heading' }, t('hooksHeading')),
                  h('div', { className: 'eh-empty' }, t('checking'))),
                h('section', { className: 'eh-sec', 'aria-labelledby': 'eh-sec-recent', style: { animationDelay: '90ms' } },
                  h('h3', { id: 'eh-sec-recent', className: 'eh-heading' }, t('recentHeading')),
                  h('div', { className: 'eh-empty' }, t('checking')))),
        )
      }
      return Section
    }

    function SectionIcon({ size, active }) {
      const px = Number.isFinite(size) ? size : 16
      return h(
        'svg',
        {
          viewBox: '0 0 16 16',
          width: px,
          height: px,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.3,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
          style: active ? { color: 'var(--dsw-alias-brand-primary)' } : undefined,
        },
        h('path', { d: 'M8.9 1.6 4 8.9h3.1l-.9 5.4 5.5-7.7H8.4l.5-5Z' }),
      )
    }

    // ------------------------------------------------------------------
    // Client service: dictionaries, styles, slot registrations.
    // ------------------------------------------------------------------
    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        // One translate bound to this namespace; it reads the active locale
        // at call time, so the nav label follows language switches.
        const t = ctx.locale.bind(NS)

        ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'event-hooks: panel dictionaries')

        ctx.effect(() => {
          if (typeof document === 'undefined' || !document.head) return undefined
          if (document.getElementById(STYLE_ID)) return undefined
          const style = document.createElement('style')
          style.id = STYLE_ID
          style.textContent = CSS
          document.head.appendChild(style)
          return () => { style.remove() }
        }, 'event-hooks: panel styles')

        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'event-hooks',
          order: 20,
          label: () => t('nav'),
          locale: NS,
          inject: () => ({}),
        }, makeSection(t)))

        ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon',
          id: 'event-hooks',
          locale: NS,
          inject: () => ({}),
        }, SectionIcon))
      },
    }
  },
})
