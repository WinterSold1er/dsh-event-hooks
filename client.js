/**
 * dsh-event-hooks — browser half: the Settings → Event hooks instrument panel.
 *
 * Loaded by the DSH client module loader as a lazy factory (id === package
 * name). React comes from the browser module table; no Harness Client package
 * is required — every control below is written inline and styled with host
 * theme tokens (--dsw-alias-*). All data comes from the plugin's owner-only
 * JSON routes under /plugin/event-hooks.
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
    // layouts: SIG is the desktop horizontal map (configured event rows fan
    // into a junction, a trunk runs through the HOOKS node, one link reaches
    // the EXECUTOR node); SIGV is the ≤480px vertical compact map — the same
    // ticks run straight out of their own row's right edge into ONE fixed-x
    // vertical trunk that enters the HOOKS rail vertically, then EXECUTOR
    // stacks below. Row positions are
    // DERIVED, not fixed arrays: only configured events get their own row,
    // and every unconfigured event collapses into ONE "+n unwired" row (the
    // fan never draws dead wires). midY / junctionY follow the row block, so
    // the nodes stay centered whatever the configured count is.
    const SIG = {
      row0: 12,
      rowStep: 15,
      // midY clamp keeps HOOKS (midY±20) and EXECUTOR (midY±24) inside the
      // viewBox for any row count, including a single-row fan.
      minMid: 28,
      maxMid: 86,
      tickX: 3,
      labelX: 12,
      // lineX leaves room for the longest label (turn-max-tokens, 15 chars)
      // at the 14.5px desktop label size + 0.04em tracking, even with a wide
      // monospace fallback (0.65em advance): 12 + 15×0.69×14.5 ≈ 162 < 166.
      lineX: 166,
      junctionX: 194,
      hooks: { x: 224, w: 100, h: 40 },
      executor: { x: 424, w: 112, h: 48 },
      capDy: 15.5,
      countDy: 32,
      execCapDy: 14,
      execLine2Dy: 29,
      execLine3Dy: 41,
    }
    const SIGV = {
      row0: 14,
      rowStep: 18,
      tickX: 8,
      labelX: 20,
      // Bus geometry: every wire leaves the RIGHT EDGE of its own row
      // (rowEndX, at row-height centre) and joins ONE fixed-x vertical trunk
      // (trunkX); the trunk then enters the HOOKS rail vertically. No wire
      // ever starts in empty space and the right half is never blank.
      // rowEndX clears the longest label (turn-max-tokens, 15 chars) at the
      // 11px label size even with a wide mono fallback: 20 + 15×0.69×11 ≈ 134 < 146.
      rowEndX: 146,
      trunkX: 188,
      // Full-width rails: the trunk lands on the HOOKS rail's top edge, so
      // the rail spans the whole row block — no corner of the map dies.
      hooks: { x: 8, w: 224, h: 34 },
      executor: { x: 8, w: 224, h: 44 },
      capDy: 14,
      countDy: 29,
      execCapDy: 14,
      execLine2Dy: 28,
      execLine3Dy: 39,
    }

    // ------------------------------------------------------------------
    // Locale dictionaries (English baseline + Chinese).
    // ------------------------------------------------------------------
    const en = {
      nav: 'Event hooks',
      title: 'Event hooks',
      tagline: 'Python or shell code that runs when DSH events happen.',
      listening: 'Listening · {n} hooks',
      checking: 'Checking…',
      retry: 'Retry',
      hooksCount: '{n} hooks',
      overviewLabel: 'Overview',
      successStat: 'Success rate',
      // The success-rate cell shows an em dash with no runs recorded; the
      // caption says why instead of leaving a bare dash on screen.
      noRunsYet: 'no runs yet',
      runsLabel: 'last {n} runs',
      interpretersLabel: 'Interpreters',
      hooksHeading: 'Hooks',
      hooksEmpty: 'No hooks configured yet — open “How to configure” in the Hooks heading for examples, then add a hook under `hooks:` in cordis.patch.yml.',
      runTest: 'Run test',
      running: 'Running…',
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
      // no-hooks variant points at the “How to configure” dialog trigger
      // in the Hooks heading instead, and never quotes a control that is
      // not rendered.
      recentEmptyNoHooks: 'Nothing recorded yet. Runs only come from hooks — open “How to configure” (Hooks heading) for copyable examples, put one into cordis.patch.yml; every fired run and test run will be logged here.',
      recentEmptyWithHooks: 'Nothing recorded yet. Use Run test on a hook in the Hooks list above, or wait for a matching event — runs appear here.',
      showOutput: 'Show output',
      hideOutput: 'Hide output',
      dictionaryHeading: 'Event dictionary',
      configHeading: 'Configuration',
      configHelpTrigger: 'How to configure',
      close: 'Close',
      configNote: 'Every hook is your own code: the plugin only runs it when an event fires. Add hooks under `hooks:` in cordis.patch.yml — copy an example and adapt it:',
      viewFullCode: 'View full code',
      collapseCode: 'Collapse code',
      eventCodeMapHeading: 'Event → code',
      noHookForEvent: 'not configured',
      mapHookCodeHint: 'first line of the hook script',
      exampleForwardHeading: 'Example · forward an event to your own local endpoint',
      exampleForwardCode: '# User-side example — your own code, your own local endpoint.\n# The plugin only runs this script when an event fires; it neither\n# ships nor knows anything about the endpoint below. Placeholders only:\n# replace the URL and the package with your own.\nhooks:\n  - name: forward-event\n    events: [turn-complete, needs-input]\n    runtime: shell\n    timeoutMs: 5000\n    script: |\n      curl -sS -m 5 -X POST http://127.0.0.1:8080/send \\\n        -H \'Content-Type: application/json\' \\\n        -d "{\\"title\\":\\"DSH ${DSH_EVENT}\\",\\"content\\":\\"${DSH_SUMMARY}\\",\\"targetPackage\\":\\"com.example.app\\"}"',
      exampleLogHeading: 'Example · a generic hook (append a log line)',
      exampleLogCode: '# Generic example — pure local work, no network involved.\nhooks:\n  - name: log-turns\n    events: [turn-complete]\n    runtime: python\n    timeoutMs: 5000\n    script: |\n      import json, sys\n      payload = json.load(sys.stdin)\n      with open(\'/tmp/dsh-hooks.log\', \'a\', encoding=\'utf-8\') as fh:\n          fh.write(json.dumps(payload, ensure_ascii=False) + \'\\n\')',
      copy: 'Copy',
      copied: 'Copied',
      // Copy feedback: the button label itself is the accessible name; these
      // two strings feed the polite live region beside it, and copyFailed is
      // the visible fallback label when every clipboard path failed.
      copyFailed: 'Copy failed',
      copiedAnnounce: 'Copied to clipboard.',
      copyFailedAnnounce: 'Copy failed — select the code and copy it manually.',
      loadFailed: 'Could not load panel data.',
      refresh: 'Refresh',
      interpreterHint: 'Set interpreters.python / interpreters.shell in cordis.patch.yml',
      statusSummaryLoading: 'Event hooks panel: loading configuration.',
      statusSummaryHead: 'Event hooks panel: {hooks} hooks configured, covering {events} of {total} event types.',
      statusSummaryRuns: ' {n} runs recorded recently.',
      // figcaption for the signal map: the one plain-language sentence that
      // carries the whole diagram for assistive tech.
      signalCaption: 'Signal route: {hooks} hooks covering {events} of {total} event types. Executors: {runtimes}. Last run: {status}.',
      lastRunOk: 'ok',
      lastRunFail: 'failed',
      lastRunNone: 'none yet',
      evConfigured: '{event} · configured',
      evUnconfigured: '{event} · not configured',
      // Focus management: the panel's first focusable element is a skip link
      // that jumps past the head to the main content container.
      skipToMain: 'Skip to main content',
      // Instrument-tile secondary readout label (configured event count).
      eventsCoverLabel: 'Events covered',
      // Signal map: every unconfigured event collapses into ONE row instead
      // of drawing a dead dashed wire per event.
      unwired: '+{n} unwired',
      unwiredRowTitle: '{n} event types are not wired to any hook: {events}.',
      hooksNodeTitle: 'Hooks node · {n} hooks configured',
      executorNodeTitle: 'Executor node · {runtimes} · last run {status}',
      executorIdle: 'idle',
      execOk: 'ok',
      execFail: 'failed',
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
      listening: '监听中 · {n} 个钩子',
      checking: '检查中…',
      retry: '重试',
      hooksCount: '{n} 个钩子',
      overviewLabel: '概览',
      successStat: '成功率',
      noRunsYet: '尚无运行',
      runsLabel: '近 {n} 次运行',
      interpretersLabel: '解释器',
      hooksHeading: '钩子',
      hooksEmpty: '尚未配置钩子——点「钩子」标题旁的「配置说明」查看示例，然后在 cordis.patch.yml 的 hooks: 下添加。',
      runTest: '运行测试',
      running: '运行中…',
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
      // 存在的入口（「钩子」标题旁的「配置说明」按钮 + 弹窗内复制按钮）。
      recentEmptyNoHooks: '还没有运行记录。运行只会由钩子产生——点「配置说明」查看可复制的示例，写入 cordis.patch.yml；之后每次触发与试跑都会记录在这里。',
      recentEmptyWithHooks: '还没有运行记录。在上方「钩子」列表里点「运行测试」，或等待匹配事件触发，运行会出现在这里。',
      showOutput: '查看输出',
      hideOutput: '收起输出',
      dictionaryHeading: '事件字典',
      configHeading: '配置',
      configHelpTrigger: '配置说明',
      close: '关闭',
      configNote: '每个钩子都是你自己的代码：插件只在事件发生时运行它。在 cordis.patch.yml 的 hooks: 下添加钩子——复制示例并修改：',
      viewFullCode: '查看完整代码',
      collapseCode: '收起代码',
      eventCodeMapHeading: '事件 → 代码',
      noHookForEvent: '未配置',
      mapHookCodeHint: '钩子脚本首行',
      exampleForwardHeading: '示例 · 把事件转发给你自己的本机端点',
      exampleForwardCode: '# 用户侧示例——你自己的代码、你自己运行的本机端点。\n# 插件只在事件发生时运行下面的脚本；它不内置、也不感知该端点。\n# 仅为占位示例：请把 URL 与包名替换为你自己的。\nhooks:\n  - name: forward-event\n    events: [turn-complete, needs-input]\n    runtime: shell\n    timeoutMs: 5000\n    script: |\n      curl -sS -m 5 -X POST http://127.0.0.1:8080/send \\\n        -H \'Content-Type: application/json\' \\\n        -d "{\\"title\\":\\"DSH ${DSH_EVENT}\\",\\"content\\":\\"${DSH_SUMMARY}\\",\\"targetPackage\\":\\"com.example.app\\"}"',
      exampleLogHeading: '示例 · 通用钩子（追加一行日志）',
      exampleLogCode: '# 通用示例——纯本地操作，不涉及网络。\nhooks:\n  - name: log-turns\n    events: [turn-complete]\n    runtime: python\n    timeoutMs: 5000\n    script: |\n      import json, sys\n      payload = json.load(sys.stdin)\n      with open(\'/tmp/dsh-hooks.log\', \'a\', encoding=\'utf-8\') as fh:\n          fh.write(json.dumps(payload, ensure_ascii=False) + \'\\n\')',
      copy: '复制',
      copied: '已复制',
      copyFailed: '复制失败',
      copiedAnnounce: '已复制到剪贴板。',
      copyFailedAnnounce: '复制失败，请手动选择代码复制。',
      loadFailed: '面板数据加载失败。',
      refresh: '刷新',
      interpreterHint: '在 cordis.patch.yml 中设置 interpreters.python / interpreters.shell',
      statusSummaryLoading: '事件钩子面板：正在加载配置。',
      statusSummaryHead: '事件钩子面板：已配置 {hooks} 个钩子，覆盖 {total} 类事件中的 {events} 类。',
      statusSummaryRuns: '最近记录 {n} 次运行。',
      // 信号图的 sr-only 图注：用一句白话携带整张图的信息。
      signalCaption: '信号路由：{hooks} 个钩子覆盖 {total} 类事件中的 {events} 类。解释器：{runtimes}。最近一次执行：{status}。',
      lastRunOk: '成功',
      lastRunFail: '失败',
      lastRunNone: '尚无',
      evConfigured: '{event} · 已配置',
      evUnconfigured: '{event} · 未配置',
      // 焦点管理：面板内第一个可聚焦元素是跳转链接，跳过头部直达主内容容器。
      skipToMain: '跳到主要内容',
      // 仪器瓦片次级读数标签（已覆盖事件数）。
      eventsCoverLabel: '事件覆盖',
      // 信号图：所有未配置事件折叠为一行「+n unwired」，不再逐条画死线。
      unwired: '+{n} unwired',
      unwiredRowTitle: '{n} 类事件未接线到任何钩子：{events}。',
      hooksNodeTitle: '钩子汇聚节点 · 已配置 {n} 个钩子',
      executorNodeTitle: '执行器节点 · {runtimes} · 最近一次执行{status}',
      executorIdle: '空闲',
      execOk: '成功',
      execFail: '失败',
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
.eh-root { display: flex; flex-direction: column; gap: 12px; padding: 2px 2px 20px; color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 1.45; position: relative; --eh-ease: cubic-bezier(0.22, 0.75, 0.25, 1); }
/* Skip link: the panel's FIRST focusable element. Visually hidden (clip)
   until focused, then a real chip overlaying the panel head — no layout
   shift, keyboard-only visibility. Jumping activates it focuses the main
   content container (#eh-main, tabIndex=-1). */
.eh-skip { position: absolute; left: 8px; top: 6px; z-index: 9; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; padding: 0; margin: -1px; font-size: 12px; text-decoration: none; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); border-radius: 6px; }
.eh-skip:focus { width: auto; height: auto; clip: auto; margin: 0; padding: 6px 12px; border: 1px solid var(--dsw-alias-border-l2); box-shadow: 0 4px 14px color-mix(in srgb, var(--dsw-alias-label-primary) 14%, transparent); }
/* Main content container: the skip-link target. Keeps the root's vertical
   rhythm so wrapping the sections changes nothing visually. */
.eh-main { display: flex; flex-direction: column; gap: 12px; outline: none; }
/* Panel title: programmatic focus target on tab select (tabIndex=-1, never
   a tab stop). No focus ring for the programmatic move; a ring would only
   appear if a browser ever focused it via keyboard. */
.eh-title:focus { outline: none; }
.eh-title:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.eh-sec { background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 12px 14px; animation: eh-rise 0.34s cubic-bezier(0.22, 0.75, 0.25, 1) backwards; }
.eh-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.eh-title { margin: 0; font-size: 15px; font-weight: 650; letter-spacing: -0.01em; }
.eh-tagline { margin: 3px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12px; max-width: 34em; }
/* Status pill: a static chip (not a control) — one dot plus the plugin's
   own state: listening with N hooks, or checking while the first fetch is
   in flight. */
.eh-pill { display: inline-flex; align-items: center; gap: 6px; flex: none; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); border-radius: 999px; padding: 5px 10px; min-height: 24px; font-size: 11px; font-weight: 600; letter-spacing: 0.04em; color: var(--dsw-alias-label-secondary); }
.eh-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: var(--dsw-alias-state-idle-primary); position: relative; transition: background-color 160ms ease; }
.eh-dot.on { background: var(--dsw-alias-state-success-primary); }
.eh-dot.on::after { content: ''; position: absolute; inset: -3px; border-radius: 50%; border: 1px solid var(--dsw-alias-state-success-primary); animation: eh-pulse 2.2s ease-out infinite; }
/* Instrument tile — the panel's typographic signature: ONE hierarchical
   readout instead of four equal-weight numbers. HOOKS is the primary
   numeral (38px display-scale, tabular, tight tracking); EVENTS / RUNS /
   SUCCESS RATE sit beside it as secondary readouts (22px) separated by
   hairlines. Interpreter paths move to a full-width row at the tile bottom
   that wraps instead of truncating, with a mono hint on where to set them.
   Sentences stay in the section empty states. */
.eh-tile { display: flex; flex-direction: column; gap: 10px; }
.eh-tile-row { display: flex; align-items: stretch; }
.eh-tile-main { flex: none; display: flex; flex-direction: column; gap: 2px; min-width: 72px; padding-right: 14px; }
.eh-tile-main b { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-variant-numeric: tabular-nums; font-size: 38px; font-weight: 600; line-height: 1; letter-spacing: -0.025em; }
.eh-tile-main > span { color: var(--dsw-alias-label-secondary); font-size: 11px; margin-top: 4px; }
.eh-tile-read { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 2px; padding: 1px 14px; border-left: 1px solid var(--dsw-alias-border-l2); }
.eh-tile-read b { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-variant-numeric: tabular-nums; font-size: 22px; font-weight: 600; line-height: 1; letter-spacing: -0.02em; }
.eh-tile-read > span { color: var(--dsw-alias-label-secondary); font-size: 11px; margin-top: 4px; }
/* The em-dash caption under a secondary numeral (e.g. success rate with zero
   runs): same 11px secondary ink as the label, pulled closer to the numeral
   so the two small lines never read as one run-on sentence. */
.eh-tile-read .eh-stat-cap { margin-top: 2px; }
/* One-shot 180ms slide-in for numerals that changed since the previous
   render; first paint and unchanged polls stay still. */
.eh-kpi-in { animation: eh-kpi-in 180ms var(--eh-ease); }
/* Interpreter row: full-width tile footer, hairline-separated from the
   readouts above; the value is data ink, the hint is secondary. */
.eh-tile-interp { display: flex; flex-wrap: wrap; align-items: baseline; gap: 3px 8px; border-top: 1px solid var(--dsw-alias-border-l2); padding-top: 8px; }
.eh-tile-interp-label { flex: none; color: var(--dsw-alias-label-secondary); font-size: 11px; }
.eh-tile-interp-value { min-width: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; line-height: 1.5; overflow-wrap: anywhere; }
.eh-hint { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; line-height: 1.45; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
/* Section headings double as the skeleton kickers: mono uppercase ink with a
   decorative prefix (see .eh-kick) — a small square (the map node's shape)
   plus a mono number — that is aria-hidden, so assistive tech only ever
   hears the plain heading text. Heading levels never change. */
.eh-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin: 0 0 8px; font-size: 11px; font-weight: 650; letter-spacing: 0.08em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.eh-heading .eh-count { font-weight: 400; letter-spacing: 0; text-transform: none; }
.eh-kick { display: inline-flex; align-items: center; gap: 7px; min-width: 0; }
.eh-kick-dot { flex: none; width: 5px; height: 5px; border-radius: 1px; background: var(--dsw-alias-label-secondary); }
.eh-kick-num { flex: none; }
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
/* Unconfigured chips keep the dashed hairline language but sit on the SAME
   opaque layer-2 fill as every other chip — a deterministic background for
   contrast computation (label-secondary ≥4.5:1 on it in both themes). */
.eh-chip.cold { border-style: dashed; border-color: var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary); }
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
.eh-btn:focus-visible, .eh-link:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.eh-spin { width: 10px; height: 10px; border-radius: 50%; border: 1.5px solid var(--dsw-alias-border-l2); border-top-color: var(--dsw-alias-brand-primary); animation: eh-rotate 0.7s linear infinite; flex: none; }
/* Collapsibles: grid-template-rows 0fr→1fr height animation plus a delayed
   visibility flip so collapsed content is skipped by screen readers; every
   expansion in the panel shares one easing (--eh-ease) and 200ms duration. */
.eh-collapse { display: grid; grid-template-rows: 0fr; visibility: hidden; transition: grid-template-rows 200ms var(--eh-ease), visibility 0s linear 200ms; }
.eh-collapse-open { grid-template-rows: 1fr; visibility: visible; transition: grid-template-rows 200ms var(--eh-ease), visibility 0s linear 0s; }
.eh-collapse-inner { overflow: hidden; min-height: 0; }
/* Hook code block: the script is visible by default (first lines); the
   expand button sits under it, left-aligned with the code. */
.eh-codeblock { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
.eh-codeblock .eh-script { margin: 8px 0 0; width: 100%; box-sizing: border-box; }
/* Code blocks never wrap mid-string: long payload lines scroll inside the
   block (thin hairline scrollbar) instead of breaking the page or the
   string. */
.eh-script { margin: 8px 0 0; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: var(--dsw-alias-bg-base); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; line-height: 1.5; white-space: pre; overflow-x: auto; color: var(--dsw-alias-label-secondary); scrollbar-width: thin; scrollbar-color: var(--dsw-alias-border-l2) transparent; }
.eh-script::-webkit-scrollbar { height: 5px; width: 5px; }
.eh-script::-webkit-scrollbar-thumb { background: var(--dsw-alias-border-l2); border-radius: 999px; }
/* Example code pane: the block keeps its internal horizontal scroll, and a
   thin scrollbar plus a right-edge fade are the visible scroll cues. The
   fade only shows while content remains to the right (scroll-state classes
   on the wrapper), so short examples stay clean. */
.eh-script-fade { position: relative; margin: 8px 0 0; }
.eh-script-fade > .eh-script { margin-top: 0; }
.eh-script-fade::after { content: ''; position: absolute; top: 1px; bottom: 1px; right: 1px; width: 30px; pointer-events: none; background: linear-gradient(to right, transparent, var(--dsw-alias-bg-base)); opacity: 0; transition: opacity 160ms ease; }
.eh-script-fade.is-scrollable:not(.is-at-end)::after { opacity: 1; }
.eh-result { margin-top: 7px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 11.5px; }
/* Verdict row: the WORD carries the meaning and stays at label-primary ink
   (≥4.5:1 on the layer-1 surface in BOTH themes — the state tokens themselves
   are only ~2.3:1 green on white in light) while the state is conveyed by a
   colour carrier: a small dot before the word (success / error / warn). The
   dot is redundant decoration, never the sole state channel. The line itself
   is mono uppercase (status · exit · duration) at 11.5px / 600 with tracking. */
.eh-result .eh-verdict { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-weight: 600; letter-spacing: 0.06em; font-size: 11.5px; text-transform: uppercase; display: inline-flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-primary); transform-origin: left center; animation: eh-flash 180ms ease-out; }
.eh-result .eh-verdict::before { content: ''; width: 7px; height: 7px; border-radius: 50%; flex: none; background: var(--dsw-alias-state-success-primary); }
.eh-result .eh-verdict.fail::before { background: var(--dsw-alias-state-error-primary); }
.eh-result .eh-verdict.warn::before { background: var(--dsw-alias-state-warn-primary); }
.eh-result .eh-output { color: var(--dsw-alias-label-secondary); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10.5px; white-space: pre-wrap; word-break: break-word; width: 100%; margin: 2px 0 0; padding: 6px 8px; border-radius: 6px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); max-height: 140px; overflow-y: auto; }
/* One-shot 180ms flash when a copy confirmation lands next to the button. */
.eh-feedback-new { display: inline-block; transform-origin: left center; animation: eh-flash 180ms ease-out; }
.eh-timeline { display: flex; flex-direction: column; list-style: none; margin: 0; padding: 0; }
/* Signal-timeline row: mono timestamp, a hairline rail carrying a state node
   (solid = ok, hollow = failed, half-filled = timeout — colour is only the
   carrier), the event · hook label in mono uppercase, and the duration as a
   sparkline: a 4px square-ended bar scaled to the longest run (longest =
   100%, floor 8%) beside mono exit/status text. The rail is a grid item
   spanning every row of the li with negative margins cancelling the row
   padding, so wrapped rows and neighbouring rows keep ONE continuous line. */
.eh-run { display: grid; grid-template-columns: auto 1px minmax(0, 1fr); column-gap: 9px; row-gap: 6px; padding: 5px 0; position: relative; }
.eh-run .eh-time { grid-column: 1; align-self: center; color: var(--dsw-alias-label-secondary); font-size: 10.5px; font-variant-numeric: tabular-nums; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.eh-run-rail { grid-column: 2; grid-row: 1 / -1; margin: -5px 0; align-self: stretch; background: var(--dsw-alias-border-l2); position: relative; }
.eh-run-rail::before { content: ''; position: absolute; left: 50%; top: 9px; transform: translateX(-50%); width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-state-success-primary); }
.eh-run.fail .eh-run-rail::before { background: transparent; border: 1.5px solid var(--dsw-alias-state-error-primary); }
.eh-run.timeout .eh-run-rail::before { background: linear-gradient(90deg, var(--dsw-alias-state-warn-primary) 50%, transparent 50%); border: 1.5px solid var(--dsw-alias-state-warn-primary); }
.eh-run.eh-run-new { animation: eh-land 220ms var(--eh-ease) backwards; }
.eh-run-body { grid-column: 3; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.eh-run-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10.5px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); }
.eh-run-meter { margin-left: auto; flex: none; display: inline-flex; align-items: center; gap: 8px; }
.eh-run-meter-track { position: relative; width: 120px; height: 4px; background: color-mix(in srgb, var(--dsw-alias-label-primary) 9%, transparent); }
.eh-run-meter-bar { position: absolute; top: 0; bottom: 0; left: 0; border-radius: 0; background: var(--dsw-alias-label-secondary); }
.eh-run-stat { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10.5px; font-variant-numeric: tabular-nums; letter-spacing: 0.04em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.eh-dict { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 14px; margin: 0; }
.eh-dictitem { min-width: 0; margin: 0; }
.eh-dictitem dt { margin: 0; }
.eh-dictitem dt .eh-chip { margin-bottom: 2px; }
.eh-dictitem dd { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 11px; }
/* Event → code rows: ONE grid per row so every event name, every handling-
   hook count and every first script line share identical column widths
   (1.1fr / 1.6fr) — no ragged per-row layout. Unconfigured events render a
   single nowrap secondary label on an opaque layer-2 chip (deterministic
   background for contrast checks, ≥4.5:1 in both themes) that never wraps
   or orphans. Multiple hooks for one event stack inside the code column. */
.eh-map { display: flex; flex-direction: column; gap: 7px; margin: 0; }
.eh-map-item { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1.6fr); gap: 4px 14px; align-items: baseline; margin: 0; }
.eh-map-ev { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; min-width: 0; margin: 0; }
.eh-map-count { flex: none; color: var(--dsw-alias-label-secondary); font-size: 11px; font-variant-numeric: tabular-nums; }
.eh-map-val { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; min-width: 0; margin: 0; }
.eh-map-none { display: inline-block; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); border: 1px dashed var(--dsw-alias-border-l2); border-radius: 5px; padding: 1px 7px; font-size: 11px; white-space: nowrap; }
.eh-map-hook { display: flex; align-items: baseline; gap: 6px; min-width: 0; max-width: 100%; }
.eh-map-hookname { font-weight: 550; flex: none; display: inline-flex; align-items: baseline; gap: 4px; }
.eh-map-code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10.5px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.eh-note { margin: 0 0 10px; color: var(--dsw-alias-label-secondary); font-size: 11.5px; }
.eh-empty { border: 1px dashed var(--dsw-alias-border-l2); border-radius: 7px; padding: 10px 12px; color: var(--dsw-alias-label-secondary); font-size: 11.5px; }
/* Configuration-help dialog: opens on demand from the Hooks heading, so
   the home page only ever shows real configuration. One centered 520px
   column on desktop; a full-width bottom sheet at ≤480px. Theme tokens
   only — the scrim is a color-mix of the base surface token. */
.eh-modal-backdrop { position: fixed; inset: 0; z-index: 60; display: flex; align-items: center; justify-content: center; padding: 20px; background: color-mix(in srgb, var(--dsw-alias-bg-base) 55%, transparent); animation: eh-fade 160ms ease-out; }
.eh-modal { box-sizing: border-box; width: min(520px, 100%); max-height: min(78vh, 640px); overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--dsw-alias-border-l2) transparent; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; padding: 14px 16px 16px; box-shadow: 0 14px 40px color-mix(in srgb, var(--dsw-alias-label-primary) 16%, transparent); animation: eh-modal-in 180ms var(--eh-ease); }
.eh-modal:focus { outline: none; }
.eh-modal-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.eh-modal-title { margin: 0; font-size: 13px; font-weight: 650; letter-spacing: 0.02em; color: var(--dsw-alias-label-primary); }
.eh-help-trigger { margin-left: auto; }
.eh-error { display: flex; align-items: center; gap: 8px; border: 1px solid var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); border-radius: 7px; padding: 6px 10px; font-size: 11.5px; background: transparent; }
.eh-live { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.eh-sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; margin: -1px; padding: 0; }
/* Signal map — the panel's signature visual: one compact routing diagram.
   Seven event ticks fan into a junction; a trunk runs through the HOOKS
   node; a single link reaches the EXECUTOR node. Pure token strokes, never
   literal colors. Two layouts share this one styling: the horizontal map
   (.eh-sig-h) above 480px, the vertical compact map (.eh-sig-v) at ≤480px.
   The thin run pulse is stroke-dashoffset only, fires once per new run
   (WAAPI, JS-guarded against prefers-reduced-motion), never loops; the
   static markup is inert and invisible until then. */
.eh-signal { padding: 10px 12px 8px; }
.eh-signal-scroll { overflow-x: auto; scrollbar-width: thin; scrollbar-color: var(--dsw-alias-border-l2) transparent; }
.eh-signal-scroll::-webkit-scrollbar { height: 5px; }
.eh-signal-scroll::-webkit-scrollbar-thumb { background: var(--dsw-alias-border-l2); border-radius: 999px; }
.eh-signal-scroll svg { display: block; width: 100%; height: auto; background: var(--dsw-alias-bg-layer-1); }
.eh-signal-scroll svg.eh-sig-v { display: none; }
.eh-signal text { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.eh-sig-node-on { fill: var(--dsw-alias-label-primary); }
.eh-sig-node-off { fill: none; stroke: var(--dsw-alias-border-l2); stroke-width: 1.8; stroke-dasharray: 1.6 1.4; animation: eh-sig-drift3 8s linear infinite; }
/* Event labels must read at 1x: 14.5 user units render ≈12 px on the
   desktop map (svg scales 0.83x); the vertical map keeps the same 11 px
   floor (svg scales ≈1.08x, so ≥11 px rendered). Monospace + 0.04em
   tracking, secondary/primary ink tokens only. */
.eh-sig-label-on { fill: var(--dsw-alias-label-primary); font-size: 11px; letter-spacing: 0.04em; }
.eh-sig-label-off { fill: var(--dsw-alias-label-secondary); font-size: 11px; letter-spacing: 0.04em; }
.eh-sig-h .eh-sig-label-on, .eh-sig-h .eh-sig-label-off { font-size: 14.5px; }
/* Wired events carry a secondary-stroke solid line; unwired ones stay
   dashed hairline — the same on/off language as the event chips. Widths
   are set so the fan reads at 1x: 1.6 user units ≈ 1.3 screen px on the
   desktop map. */
.eh-sig-line-on { fill: none; stroke: var(--dsw-alias-label-secondary); stroke-width: 2.8; opacity: 0.8; animation: eh-sig-breathe 9s linear infinite; }
.eh-sig-line-off { fill: none; stroke: var(--dsw-alias-label-secondary); stroke-width: 2.8; stroke-dasharray: 2.5 2.5; opacity: 0.45; animation: eh-sig-drift 8s linear infinite; }
.eh-sig-trunk { fill: none; stroke: var(--dsw-alias-label-secondary); stroke-width: 3; opacity: 0.8; animation: eh-sig-breathe 9s linear infinite; }
.eh-sig-junction { fill: var(--dsw-alias-border-l2); }
.eh-sig-box { fill: var(--dsw-alias-bg-layer-2); stroke: var(--dsw-alias-label-primary); stroke-width: 1.2; }
.eh-sig-cap { font-size: 10px; font-weight: 600; letter-spacing: 0.14em; fill: var(--dsw-alias-label-secondary); }
.eh-sig-count { font-size: 15px; font-weight: 650; font-variant-numeric: tabular-nums; fill: var(--dsw-alias-label-primary); }
/* EXECUTOR node sub-lines: runtimes and the last-run verdict both read in
   secondary ink (the same ≥4.5:1 discipline as the verdict rows); the run
   verdict's state is carried by a small colour dot before it, never by
   state-token text (which is only ~2.3:1 green on white in light). */
.eh-sig-sub { font-size: 10.5px; font-variant-numeric: tabular-nums; fill: var(--dsw-alias-label-secondary); }
.eh-sig-dot-ok { fill: var(--dsw-alias-state-success-primary); }
.eh-sig-dot-fail { fill: var(--dsw-alias-state-error-primary); }
.eh-signal-pulse { fill: none; stroke: var(--dsw-alias-label-primary); stroke-width: 1.3; opacity: 0.85; }
/* Idle breathing, tuned so the signature reads at 1x (and moves enough
   pixels between two frames ~1s apart to be unmistakable): solid wired
   wires breathe opacity 0.75↔0.9 while dashed wires march
   stroke-dashoffset. Every per-cycle displacement is an exact multiple
   of its dash pattern's period (60 = 12×5 for the 2.5/2.5 event lines,
   12 = 4×3 for the 1.6/1.4 event ticks) so each loop wraps seamlessly.
   The march speeds are the calmest that still displace a half period
   modulo the pattern over ANY 1s window (7.5 mod 5 = 2.5, 1.5 mod 3 =
   1.5): the frame-to-frame pixel difference is then phase-independent —
   every 1s pair of frames shows the maximum dash shift, which is what
   makes the idle state verifiably alive instead of depending on capture
   luck. Unconfigured fan lines keep the secondary ink at 0.45 opacity —
   the dash pattern plus the halved ink is what separates them from
   configured solid wires, and the brighter ink keeps the marching edge
   pixels well above the visibility floor. Frozen completely under
   prefers-reduced-motion. */
@keyframes eh-sig-breathe {
  0% { opacity: 0.75; }
  50% { opacity: 0.9; }
  100% { opacity: 0.75; }
}
@keyframes eh-sig-drift {
  from { stroke-dashoffset: 0; }
  to { stroke-dashoffset: 60; }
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
@keyframes eh-fade { from { opacity: 0; } }
@keyframes eh-modal-in { from { opacity: 0; transform: translateY(8px) scale(0.98); } }
@media (prefers-reduced-motion: reduce) {
  .eh-sec { animation: none; }
  .eh-dot.on::after { animation: none; opacity: 0; }
  .eh-spin { animation-duration: 1.6s; }
  .eh-btn, .eh-pill, .eh-dot, .eh-btn.primary::after, .eh-btn.ghost::after { transition: none; }
  /* The signal-map pulse is WAAPI-driven; its JS guard checks
     prefers-reduced-motion before animating, so nothing loops here. */
  .eh-run.eh-run-new, .eh-result .eh-verdict, .eh-feedback-new, .eh-kpi-in { animation: none; }
  /* Idle wire breathing is motion too — fully static under reduce. */
  .eh-sig-line-on, .eh-sig-line-off, .eh-sig-trunk, .eh-sig-node-off { animation: none; }
  /* Dialog entrance is motion too — instant under reduce. */
  .eh-modal-backdrop, .eh-modal { animation: none; }
  /* Collapse height + scroll-fade opacity are motion too. */
  .eh-collapse { transition: none; }
  .eh-script-fade::after { transition: none; }
}
/* ≤480px: the instrument tile keeps its one-row hierarchy with one step
   down (primary 36px / secondary 20px, tighter hairline padding), the
   signal map swaps to its vertical compact layout (ticks → HOOKS → EXECUTOR
   all visible, no horizontal scroll), hook rows become cards (name / tags
   / actions on their own lines), dictionary goes single column, code font
   drops one step, bottom padding tightens. The Event → code grid keeps its
   two aligned columns (the chip column may wrap its count badge). */
@media (max-width: 480px) {
  .eh-root { padding-bottom: 8px; }
  .eh-tile-main { min-width: 60px; padding-right: 10px; }
  .eh-tile-main b { font-size: 36px; }
  .eh-tile-read { padding: 1px 10px; }
  .eh-tile-read b { font-size: 20px; }
  .eh-map-item { gap: 4px 10px; }
  .eh-run-meter-track { width: 40px; }
  /* Event→code first line: on phones the code column wraps to at most two
     lines instead of truncating mid-token with no scroll affordance. */
  .eh-map-code { white-space: normal; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; text-overflow: clip; }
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
  /* The help dialog becomes a full-width bottom sheet: still closable,
     still fully readable, no horizontal overflow. */
  .eh-modal-backdrop { padding: 0; align-items: flex-end; }
  .eh-modal { width: 100%; max-width: none; max-height: 82vh; border-radius: 14px 14px 0 0; border-bottom: none; }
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

    // The head pill is a pure plugin state, not a control: one dot plus
    // "listening · N hooks" once the first status landed, "checking…"
    // while the fetch is in flight.
    function StatusPill({ status, t }) {
      const loaded = Boolean(status)
      const hooks = status && status.config && Array.isArray(status.config.hooks)
        ? status.config.hooks.length
        : 0
      return h(
        'span',
        { className: 'eh-pill' },
        h('span', { className: loaded ? 'eh-dot on' : 'eh-dot', 'aria-hidden': true }),
        h('span', null, loaded ? t('listening', { n: hooks }) : t('checking')),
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

    // Section kicker — the page-skeleton vocabulary shared with the signal
    // map: one small square (the map node's shape) plus a mono uppercase
    // number prefix. Purely decorative: dot and number are aria-hidden, so
    // assistive tech hears the plain heading text, never "oh one slash".
    // Heading levels themselves never change.
    function SecKick({ n, label }) {
      return h(
        'span',
        { className: 'eh-kick' },
        h('span', { className: 'eh-kick-dot', 'aria-hidden': true }),
        n ? h('span', { className: 'eh-kick-num', 'aria-hidden': true }, `${n} / `) : null,
        label,
      )
    }

    // One instrument tile: the HOOKS count is the primary numeral; EVENTS /
    // RUNS / SUCCESS RATE are secondary readouts behind hairlines; the
    // interpreters move to a full-width footer row. Placeholder mode keeps
    // the exact tile geometry while the first fetch is in flight.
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
      const values = placeholder
        ? { hooks: '—', events: '—', runs: '—', success: '—' }
        : {
          hooks: String(hooks.length),
          events: `${events.size}/${EVENT_NAMES.length}`,
          runs: String(recent.length),
          success: pct === null ? '—' : `${pct}%`,
        }
      // Numerals that changed since the previous render get a one-shot 180ms
      // slide; the remount key restarts it on every later change.
      const prev = useRef(null)
      if (prev.current === null) prev.current = values
      const changed = Object.fromEntries(
        Object.keys(values).map(key => [key, prev.current[key] !== values[key]]),
      )
      prev.current = values
      const numeral = (key, value) => h('b', { key: value, className: changed[key] ? 'eh-kpi-in' : undefined }, value)
      const readout = (key, value, label, caption) => h(
        'div',
        { className: 'eh-tile-read', key },
        numeral(key, value),
        // A bare em dash reads as an unrendered placeholder; the caption
        // under the numeral says why (no runs recorded yet).
        caption ? h('span', { className: 'eh-stat-cap' }, caption) : null,
        h('span', null, label),
      )
      return h(
        'section',
        { className: 'eh-sec', 'aria-labelledby': 'eh-overview-title' },
        h('h3', { id: 'eh-overview-title', className: 'eh-heading' }, h(SecKick, { label: t('overviewLabel') })),
        h(
          'div',
          { className: 'eh-tile', 'aria-describedby': 'eh-overview-title' },
          h(
            'div',
            { className: 'eh-tile-row' },
            h(
              'div',
              { className: 'eh-tile-main' },
              numeral('hooks', values.hooks),
              h('span', null, t('hooksHeading')),
            ),
            readout('events', values.events, t('eventsCoverLabel')),
            readout('runs', values.runs, t('runsLabel', { n: RECENT_CAP })),
            readout('success', values.success, t('successStat'), !placeholder && pct === null ? t('noRunsYet') : null),
          ),
          h(
            'div',
            { className: 'eh-tile-interp' },
            h('span', { className: 'eh-tile-interp-label' }, t('interpretersLabel')),
            h('span', { className: 'eh-tile-interp-value' }, interpText),
            !placeholder && interpreters ? h('span', { className: 'eh-hint' }, t('interpreterHint')) : null,
          ),
        ),
      )
    }

    // The signature visual: a compact routing diagram from the CONFIGURED
    // event ticks, through the HOOKS node, to the EXECUTOR node (the
    // interpreters the configured hooks use, plus the last-run verdict).
    // Every unconfigured event collapses into ONE "+n unwired" row instead
    // of drawing a dead dashed wire per event — the fan only ever carries
    // live routes plus one honest summary line. Two SVG layouts render from
    // the same builders so they can never drift semantically — the
    // horizontal map above 480px, a vertical compact map at ≤480px where
    // every node stays on the first screen without horizontal scrolling.
    // Both SVGs are aria-hidden — one sr-only figcaption carries the same
    // state for assistive tech, so nothing is read twice. When a new run
    // lands, a thin ink pulse sweeps the route that run took once in
    // whichever layout is displayed (stroke-dashoffset only, 340ms, never
    // looping, never under prefers-reduced-motion). Between runs the wired
    // routes idle-breathe via CSS, frozen under reduced motion.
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

      const runtimes = [...new Set(hooks.map(hook => hook.runtime))]
      const lastRun = recent.length > 0 ? recent[recent.length - 1] : null
      const runtimesText = runtimes.length > 0 ? runtimes.join(' / ') : t('executorIdle')
      const lastStatus = lastRun
        ? (lastRun.ok ? t('lastRunOk') : t('lastRunFail'))
        : t('lastRunNone')
      const caption = t('signalCaption', {
        hooks: hooks.length,
        events: events.size,
        total: EVENT_NAMES.length,
        runtimes: runtimesText,
        status: lastStatus,
      })

      // The folded fan: one row per CONFIGURED event, plus ONE "+n unwired"
      // row when events remain. Row blocks drive midY / junctionY so the
      // nodes stay centered for any configured count.
      const configuredEvents = EVENT_NAMES.filter(event => events.has(event))
      const unwiredEvents = EVENT_NAMES.filter(event => !events.has(event))
      const unwiredCount = unwiredEvents.length
      const hRows = configuredEvents.map((event, index) => SIG.row0 + index * SIG.rowStep)
      const hLastY = hRows.length > 0 ? hRows[hRows.length - 1] : SIG.row0
      const hUnwiredY = hLastY + SIG.rowStep
      const hMidY = Math.min(Math.max((SIG.row0 + (unwiredCount > 0 ? hUnwiredY : hLastY)) / 2, SIG.minMid), SIG.maxMid)
      const hHooks = { x: SIG.hooks.x, y: hMidY - SIG.hooks.h / 2, w: SIG.hooks.w, h: SIG.hooks.h }
      const hExecutor = { x: SIG.executor.x, y: hMidY - SIG.executor.h / 2, w: SIG.executor.w, h: SIG.executor.h }
      const hViewH = Math.round(hMidY + SIG.executor.h / 2 + 12)

      const vRows = configuredEvents.map((event, index) => SIGV.row0 + index * SIGV.rowStep)
      const vLastY = vRows.length > 0 ? vRows[vRows.length - 1] : SIGV.row0
      const vUnwiredY = vLastY + SIGV.rowStep
      // The trunk lands on the HOOKS rail one step below the LOWEST row that
      // actually exists (the unwired row only exists when there are unwired
      // events); the rails span the full width, so no corner dies.
      const vHooksY = Math.max((unwiredCount > 0 ? vUnwiredY : vLastY) + 20, SIGV.row0 + 34)
      const vHooks = { x: SIGV.hooks.x, y: vHooksY, w: SIGV.hooks.w, h: SIGV.hooks.h }
      const vExecutor = { x: SIGV.executor.x, y: vHooks.y + vHooks.h + 8, w: SIGV.executor.w, h: SIGV.executor.h }
      const vEndY = vExecutor.y + vExecutor.h
      const vViewH = Math.round(vEndY + 8)

      // A pulse only knows routes that exist: an event with no row (unwired,
      // or not in the dictionary at all — e.g. a manual test run) pulses the
      // junction → executor segment only.
      const pulseRowIndex = pulse ? configuredEvents.indexOf(pulse.event) : -1

      const executorTitle = t('executorNodeTitle', { runtimes: runtimesText, status: lastStatus })

      // Shared builders: identical ticks / node bodies in both layouts,
      // parameterised only by geometry.
      const eventTicks = (geo, rows, wire, joints) => configuredEvents.map((event, index) => {
        const y = rows[index]
        return h(
          'g',
          { key: event },
          h('title', null, t('evConfigured', { event })),
          h('rect', { x: geo.tickX, y: y - 3, width: 6, height: 6, rx: 1, className: 'eh-sig-node-on' }),
          h('text', { x: geo.labelX, y: y + 3.2, className: 'eh-sig-label-on' }, event),
          h('path', { d: wire(y), className: 'eh-sig-line-on' }),
          joints ? h('circle', { cx: geo.trunkX, cy: y, r: 1.5, className: 'eh-sig-junction' }) : null,
        )
      })
      // The folded unwired row: one dashed tick + one "+n unwired" label +
      // one dashed wire — the same off-language as unconfigured chips, at
      // the same ≥11px label size as every other map label.
      const unwiredRow = (geo, y, wire, joints) => unwiredCount === 0 ? null : h(
        'g',
        null,
        h('title', null, t('unwiredRowTitle', { n: unwiredCount, events: unwiredEvents.join(', ') })),
        h('rect', { x: geo.tickX, y: y - 3, width: 6, height: 6, rx: 1, className: 'eh-sig-node-off' }),
        h('text', { x: geo.labelX, y: y + 3.2, className: 'eh-sig-label-off' }, t('unwired', { n: unwiredCount })),
        h('path', { d: wire(y), className: 'eh-sig-line-off' }),
        joints ? h('circle', { cx: geo.trunkX, cy: y, r: 1.5, className: 'eh-sig-junction' }) : null,
      )
      const nodeBox = (geo, key, node, title) => h(
        'g',
        { key },
        h('title', null, title),
        h('rect', { x: node.x, y: node.y, width: node.w, height: node.h, rx: 8, className: 'eh-sig-box' }),
        h('text', { x: node.x + node.w / 2, y: node.y + geo.capDy, textAnchor: 'middle', className: 'eh-sig-cap' }, key),
      )
      // The EXECUTOR node: which interpreters the configured hooks use, and
      // the verdict of the most recent run (secondary ink + colour dot
      // carrier — state never lives in low-contrast text). No hooks at all
      // reads as idle. The dot hugs the verdict text via a mono advance
      // estimate (CJK ≈ 1em, latin ≈ 0.63em at the 10.5px sub size) so it
      // stays aligned on both the desktop box and the full-width mobile rail.
      const executorNode = (geo, node) => {
        const verdictText = lastRun ? (lastRun.ok ? t('execOk') : t('execFail')) : null
        const verdictW = verdictText
          ? [...verdictText].reduce((acc, ch) => acc + (ch.charCodeAt(0) > 0x2e80 ? 10.5 : 6.6), 0)
          : 0
        return h(
          'g',
          null,
          h('title', null, executorTitle),
          h('rect', { x: node.x, y: node.y, width: node.w, height: node.h, rx: 8, className: 'eh-sig-box' }),
          h('text', { x: node.x + node.w / 2, y: node.y + geo.execCapDy, textAnchor: 'middle', className: 'eh-sig-cap' }, 'EXECUTOR'),
          h('text', { x: node.x + node.w / 2, y: node.y + geo.execLine2Dy, textAnchor: 'middle', className: 'eh-sig-sub' }, runtimesText),
          verdictText
            ? h(
              'g',
              null,
              h('circle', { cx: node.x + node.w / 2 - verdictW / 2 - 8, cy: node.y + geo.execLine3Dy - 3.5, r: 3, className: lastRun.ok ? 'eh-sig-dot-ok' : 'eh-sig-dot-fail' }),
              h('text', { x: node.x + node.w / 2, y: node.y + geo.execLine3Dy, textAnchor: 'middle', className: 'eh-sig-sub' }, verdictText),
            )
            : null,
        )
      }

      const horizontalWire = midY => y => `M ${SIG.lineX} ${y} C ${SIG.lineX + 10} ${y}, ${SIG.lineX + 18} ${midY}, ${SIG.junctionX} ${midY}`
      // Vertical: a straight stub out of the row's right edge into the
      // fixed-x trunk — no wire ever crosses empty space.
      const verticalWire = () => y => `M ${SIGV.rowEndX} ${y} L ${SIGV.trunkX} ${y}`
      const horizontalPulse = pulseRowIndex >= 0
        ? `M ${SIG.lineX} ${hRows[pulseRowIndex]} C ${SIG.lineX + 10} ${hRows[pulseRowIndex]}, ${SIG.lineX + 18} ${hMidY}, ${SIG.junctionX} ${hMidY} L ${hExecutor.x} ${hMidY}`
        : `M ${SIG.junctionX} ${hMidY} L ${hExecutor.x} ${hMidY}`
      const verticalPulse = pulseRowIndex >= 0
        ? `M ${SIGV.rowEndX} ${vRows[pulseRowIndex]} L ${SIGV.trunkX} ${vRows[pulseRowIndex]} L ${SIGV.trunkX} ${vEndY}`
        : `M ${SIGV.trunkX} ${vRows[0] ?? SIGV.row0} L ${SIGV.trunkX} ${vEndY}`

      return h(
        'figure',
        { className: 'eh-sec eh-signal', ref: figRef, style: { animationDelay: '22ms' } },
        h(
          'div',
          { className: 'eh-signal-scroll' },
          h(
            'svg',
            { className: 'eh-sig-h', viewBox: `0 0 545 ${hViewH}`, 'aria-hidden': true, focusable: 'false' },
            eventTicks(SIG, hRows, horizontalWire(hMidY), false),
            unwiredRow(SIG, hUnwiredY, horizontalWire(hMidY), false),
            h('path', { d: `M ${SIG.junctionX} ${hMidY} L ${hHooks.x} ${hMidY}`, className: 'eh-sig-trunk' }),
            h('path', {
              d: horizontalPulse,
              className: 'eh-signal-pulse',
              strokeDasharray: '26 4000',
              strokeDashoffset: 26,
            }),
            h('circle', { cx: SIG.junctionX, cy: hMidY, r: 2, className: 'eh-sig-junction' }),
            nodeBox(SIG, 'HOOKS', hHooks, t('hooksNodeTitle', { n: hooks.length })),
            h('text', { x: hHooks.x + hHooks.w / 2, y: hHooks.y + SIG.countDy, textAnchor: 'middle', className: 'eh-sig-count' }, String(hooks.length)),
            h('path', {
              d: `M ${hHooks.x + hHooks.w} ${hMidY} L ${hExecutor.x} ${hMidY}`,
              className: 'eh-sig-trunk',
            }),
            executorNode(SIG, hExecutor),
          ),
          h(
            'svg',
            { className: 'eh-sig-v', viewBox: `0 0 240 ${vViewH}`, 'aria-hidden': true, focusable: 'false' },
            eventTicks(SIGV, vRows, verticalWire(), true),
            unwiredRow(SIGV, vUnwiredY, verticalWire(), true),
            // The bus: one vertical trunk at the fixed x, from the first row
            // down to the HOOKS rail it lands on, then rail-to-rail.
            h('path', { d: `M ${SIGV.trunkX} ${vRows[0] ?? SIGV.row0} L ${SIGV.trunkX} ${vHooks.y}`, className: 'eh-sig-trunk' }),
            h('path', {
              d: verticalPulse,
              className: 'eh-signal-pulse',
              strokeDasharray: '26 4000',
              strokeDashoffset: 26,
            }),
            h('circle', { cx: SIGV.trunkX, cy: vHooks.y, r: 2, className: 'eh-sig-junction' }),
            nodeBox(SIGV, 'HOOKS', vHooks, t('hooksNodeTitle', { n: hooks.length })),
            h('text', { x: vHooks.x + vHooks.w / 2, y: vHooks.y + SIGV.countDy, textAnchor: 'middle', className: 'eh-sig-count' }, String(hooks.length)),
            h('path', {
              d: `M ${SIGV.trunkX} ${vHooks.y + vHooks.h} L ${SIGV.trunkX} ${vExecutor.y}`,
              className: 'eh-sig-trunk',
            }),
            executorNode(SIGV, vExecutor),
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
        // One mono uppercase line: status · exit · duration. The state stays
        // on the dot carrier; the ink stays label-primary in both themes.
        return h('div', { className: 'eh-result' },
          h('span', { className: `eh-verdict ${kind}` }, details ? `${verdictText} · ${details}` : verdictText),
          output ? h('pre', { className: 'eh-output' }, output.trimEnd()) : null)
      })()

      const announcement = (() => {
        if (testState === null || testState.phase !== 'done') return ''
        if (testState.error) return `${hook.name}: ${testState.error}`
        return `${hook.name}: ${testState.run.timedOut ? t('resultTimeout') : testState.run.ok ? t('resultOk') : t('resultFail')}`
      })()

      // Code-first row: the hook's script is visible by default (first
      // lines, monospace, newlines preserved); "View full code" expands to
      // the full server-side preview (clipped at 8 lines / 480 chars there).
      const preview = hook.scriptPreview || ''
      const lines = preview.split('\n')
      const COLLAPSED_LINES = 4
      const hasMore = lines.length > COLLAPSED_LINES
      const shownCode = open || !hasMore ? preview : `${lines.slice(0, COLLAPSED_LINES).join('\n')}\n…`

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
            h(
              'button',
              // The panel's one primary action: filled token surface, square
              // marker, and the motion hover (token step + 1px lift + ring)
              // defined in .eh-btn.primary. The ghost 配置说明 trigger keeps
              // the transparent underline-sweep language, so the two never
              // compete for the same visual weight.
              { type: 'button', className: 'eh-btn primary', onClick: run, disabled: running },
              running ? h(Spinner) : null,
              running ? t('running') : t('runTest'),
            )),
        ),
        preview
          ? h('div', { className: 'eh-codeblock' },
            h('pre', { id: scriptId, className: 'eh-script' }, shownCode),
            hasMore
              ? h(
                'button',
                {
                  type: 'button',
                  className: 'eh-btn ghost',
                  onClick: () => setOpen(!open),
                  'aria-expanded': open,
                  'aria-controls': scriptId,
                },
                open ? t('collapseCode') : t('viewFullCode'),
              )
              : null)
          : null,
        verdict,
        h('span', { className: 'eh-live', role: 'status', 'aria-live': 'polite' }, announcement),
      )
    }

    function HooksSection({ status, t, onRan, onHelpClick, helpTriggerRef }) {
      const hooks = status && status.config ? status.config.hooks : []
      return h(
        'section',
        { className: 'eh-sec', 'aria-labelledby': 'eh-sec-hooks', style: { animationDelay: '45ms' } },
        h('h3', { id: 'eh-sec-hooks', className: 'eh-heading' },
          h(SecKick, { n: '01', label: t('hooksHeading') }),
          h('span', { className: 'eh-count' }, t('hooksCount', { n: hooks.length })),
          h(
            'button',
            {
              type: 'button',
              className: 'eh-btn ghost eh-help-trigger',
              onClick: onHelpClick,
              ref: helpTriggerRef,
            },
            t('configHelpTrigger'),
          )),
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
      // text points at the Configuration examples below instead.
      const hookCount = status && status.config && Array.isArray(status.config.hooks)
        ? status.config.hooks.length
        : 0
      const newestFirst = [...recent].reverse()
      // Runs that appeared since the previous render land with a one-shot
      // animation; the first paint treats every existing run as already
      // settled so the panel does not bounce on load.
      const freshIds = useFreshRuns(recent).map(run => run.id)
      // Sparkline scale: the longest recorded run owns the full track, every
      // other bar is proportional to it, clamped at 8% so a 1ms run still
      // shows a sliver of ink.
      const maxMs = Math.max(1, ...recent.map(run => Number(run.durationMs) || 0))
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
          h(SecKick, { n: '03', label: t('recentHeading') }),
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
              // Sparkline: the bar IS the duration, scaled to the longest
              // recorded run (longest = 100%, floor 8%); exit / status and
              // duration ride beside it as mono uppercase text.
              const pct = Math.max(8, Math.round(((Number(run.durationMs) || 0) / maxMs) * 100))
              const stat = [
                run.code !== null && run.code !== undefined ? t('exitLabel', { code: run.code }) : null,
                run.signal ? t('signalLabel', { signal: run.signal }) : null,
                run.timedOut ? t('resultTimeout') : null,
                formatMs(run.durationMs),
              ].filter(Boolean).join(' · ')
              return h(
                'li',
                {
                  key: run.id,
                  className:
                    (run.ok ? 'eh-run' : run.timedOut ? 'eh-run timeout' : 'eh-run fail') +
                    (freshIds.includes(run.id) ? ' eh-run-new' : ''),
                },
                h('span', { className: 'eh-time' }, formatTime(run.time)),
                h('span', { className: 'eh-run-rail', 'aria-hidden': true }),
                h(
                  'div',
                  { className: 'eh-run-body' },
                  h('span', { className: 'eh-run-label', title: `${run.event} · ${run.hook}` }, `${run.event} · ${run.hook}`),
                  output
                    ? h(
                      'button',
                      { type: 'button', className: 'eh-btn ghost', onClick: () => toggle(run.id), 'aria-expanded': expanded, 'aria-controls': outputId },
                      expanded ? t('hideOutput') : t('showOutput'),
                    )
                    : null,
                  h(
                    'span',
                    { className: 'eh-run-meter' },
                    h(
                      'span',
                      { className: 'eh-run-meter-track', 'aria-hidden': true },
                      h('span', { className: 'eh-run-meter-bar', style: { width: `${pct}%` } }),
                    ),
                    h('span', { className: 'eh-run-stat' }, stat),
                  ),
                ),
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
        h('h3', { id: 'eh-sec-dict', className: 'eh-heading' }, h(SecKick, { n: '04', label: t('dictionaryHeading') })),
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

    // Copyable-example plumbing shared by the Configuration section. The
    // visible label doubles as the button's accessible name; a polite live
    // region beside it announces the outcome for assistive tech. Every
    // clipboard path failing degrades to a visible 复制失败 / Copy failed
    // label instead of silence, and a pending timer never outlives the mount.
    function CopyButton({ text, t }) {
      const [feedback, setFeedback] = useState(null) // null | 'copied' | 'failed'
      const timer = useRef(null)
      useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
      const copy = async () => {
        let ok = false
        try {
          await navigator.clipboard.writeText(text)
          ok = true
        } catch {
          // Fallback for contexts without the async clipboard API.
          try {
            const area = document.createElement('textarea')
            area.value = text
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
        if (timer.current) clearTimeout(timer.current)
        setFeedback(ok ? 'copied' : 'failed')
        timer.current = setTimeout(() => setFeedback(null), ok ? 1_600 : 2_400)
      }
      const label = feedback === 'copied' ? t('copied') : feedback === 'failed' ? t('copyFailed') : t('copy')
      return h(
        React.Fragment,
        null,
        h(
          'button',
          { type: 'button', className: 'eh-btn ghost', onClick: copy },
          h('span', { className: feedback ? 'eh-feedback-new' : undefined }, label),
        ),
        h(
          'span',
          { className: 'eh-live', role: 'status', 'aria-live': 'polite' },
          feedback === 'copied' ? t('copiedAnnounce') : feedback === 'failed' ? t('copyFailedAnnounce') : '',
        ),
      )
    }

    // "Event → code": every event in one pass — which hooks handle it (the
    // ×n count keeps the handling-hook number on the same aligned column as
    // every other row) and the first line of each hook's script. Every row
    // is one .eh-map-item grid, so event names, counts and code lines share
    // identical column widths; unconfigured events render a single nowrap
    // label that never wraps or orphans.
    function EventCodeMap({ status, t }) {
      const config = status && status.config ? status.config : null
      const hooks = config ? config.hooks : []
      const byEvent = new Map()
      for (const hook of hooks) {
        for (const event of hook.events) {
          if (!byEvent.has(event)) byEvent.set(event, [])
          byEvent.get(event).push(hook)
        }
      }
      return h(
        'section',
        { className: 'eh-sec', 'aria-labelledby': 'eh-sec-map', style: { animationDelay: '68ms' } },
        h('h3', { id: 'eh-sec-map', className: 'eh-heading' }, h(SecKick, { n: '02', label: t('eventCodeMapHeading') })),
        h(
          'dl',
          { className: 'eh-map' },
          EVENT_NAMES.map(event => {
            const handles = byEvent.get(event) || []
            return h(
              'div',
              { key: event, className: 'eh-map-item' },
              h('dt', { className: 'eh-map-ev' },
                h(Chip, { tone: handles.length > 0 ? 'hot' : 'cold' }, event),
                h('span', { className: 'eh-map-count' }, `×${handles.length}`)),
              h('dd', { className: 'eh-map-val' },
                handles.length === 0
                  ? h('span', { className: 'eh-map-none' }, t('noHookForEvent'))
                  : handles.map(hook => h(
                    'span',
                    { key: hook.name, className: 'eh-map-hook' },
                    h('span', { className: 'eh-map-hookname' },
                      hook.name,
                      hook.enabled ? null : h(Chip, { warn: true }, t('disabledTag'))),
                    h('code', { className: 'eh-map-code', title: t('mapHookCodeHint') },
                      (hook.scriptPreview || '').split('\n')[0] || '—'),
                  ))),
            )
          }),
        ),
      )
    }

    // Configuration help: the examples moved out of the home page into this
    // on-demand modal (opened from the Hooks heading). It is a real dialog:
    // role="dialog" + aria-modal, Esc closes it, Tab is trapped inside, and
    // the caller restores focus to the trigger button on close. The forward
    // example quotes a local endpoint the USER runs — the plugin neither
    // ships nor knows about it.
    // Example code pane: the block keeps its internal horizontal scroll, and
    // a thin scrollbar plus a right-edge fade are the visible scroll cues.
    // The fade only shows while content remains to the right (scroll-state
    // classes on the wrapper), so short examples stay clean.
    function ScriptPane({ children }) {
      const ref = useRef(null)
      const [scroll, setScroll] = useState({ scrollable: false, atEnd: true })
      useEffect(() => {
        // The wrapper itself never scrolls: the scrollable block is the child
        // it wraps (the <pre>). Measuring or listening on the wrapper would
        // see a box that always fits its content.
        const wrapper = ref.current
        const node = wrapper ? (wrapper.firstElementChild || wrapper) : null
        if (!node) return undefined
        const update = () => {
          const scrollable = node.scrollWidth > node.clientWidth + 1
          const atEnd = node.scrollLeft + node.clientWidth >= node.scrollWidth - 1
          setScroll(previous => (previous.scrollable === scrollable && previous.atEnd === atEnd ? previous : { scrollable, atEnd }))
        }
        update()
        node.addEventListener('scroll', update, { passive: true })
        window.addEventListener('resize', update)
        // The dialog opens with a size animation, so the first measurement can
        // happen before the block has its final width; a ResizeObserver on the
        // block itself catches that (and any reflow) without polling.
        const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
        if (observer) observer.observe(node)
        return () => {
          node.removeEventListener('scroll', update)
          window.removeEventListener('resize', update)
          if (observer) observer.disconnect()
        }
      }, [])
      const className = 'eh-script-fade'
        + (scroll.scrollable ? ' is-scrollable' : '')
        + (scroll.scrollable && scroll.atEnd ? ' is-at-end' : '')
      return h('div', { className, ref }, children)
    }

    const DIALOG_FOCUSABLE = 'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])'

    function ConfigHelpDialog({ open, onClose, t }) {
      const dialogRef = useRef(null)

      useEffect(() => {
        if (!open) return undefined
        const node = dialogRef.current
        if (!node) return undefined
        const focusables = () => Array.from(node.querySelectorAll(DIALOG_FOCUSABLE))
          .filter(element => !element.disabled && element.getClientRects().length > 0)
        // Move focus into the dialog: the close button first, so keyboard
        // users can act immediately and Esc is discoverable.
        const initial = focusables()[0]
        if (initial) initial.focus()
        else node.focus()
        const onKeyDown = event => {
          if (event.key === 'Escape') {
            // Close only this dialog: capture-phase stop keeps the same
            // keypress from reaching the host settings dialog underneath.
            event.preventDefault()
            event.stopPropagation()
            onClose()
            return
          }
          if (event.key !== 'Tab') return
          const items = focusables()
          if (items.length === 0) {
            event.preventDefault()
            node.focus()
            return
          }
          const first = items[0]
          const last = items[items.length - 1]
          const active = document.activeElement
          if (event.shiftKey && (active === first || active === node)) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && active === last) {
            event.preventDefault()
            first.focus()
          }
        }
        document.addEventListener('keydown', onKeyDown, true)
        return () => document.removeEventListener('keydown', onKeyDown, true)
      }, [open, onClose])

      if (!open) return null
      const examples = [
        { key: 'forward', heading: t('exampleForwardHeading'), code: t('exampleForwardCode') },
        { key: 'log', heading: t('exampleLogHeading'), code: t('exampleLogCode') },
      ]
      return h(
        'div',
        {
          className: 'eh-modal-backdrop',
          onClick: event => {
            if (event.target === event.currentTarget) onClose()
          },
        },
        h(
          'div',
          {
            className: 'eh-modal',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-labelledby': 'eh-config-help-title',
            ref: dialogRef,
            tabIndex: -1,
          },
          h(
            'div',
            { className: 'eh-modal-head' },
            h('h4', { id: 'eh-config-help-title', className: 'eh-modal-title' }, t('configHeading')),
            h('button', { type: 'button', className: 'eh-btn ghost', onClick: onClose }, t('close')),
          ),
          h('p', { className: 'eh-note' }, t('configNote')),
          examples.map((example, index) => h(
            'div',
            { key: example.key, className: 'eh-config-example', style: index === 0 ? undefined : { marginTop: 12 } },
            h(
              'h4',
              { className: 'eh-heading', style: { marginBottom: 6 } },
              example.heading,
              h(CopyButton, { text: example.code, t }),
            ),
            h(ScriptPane, null, h('pre', { className: 'eh-script' }, example.code)),
          )),
        ),
      )
    }

    // The settings section: built per namespace translate so it closes over
    // `t` (bound once in apply).
    function makeSection(t) {
      function Section() {
        const [state, setState] = useState({ status: null, error: '', checking: false })
        // Configuration-help dialog: opened from the Hooks heading button,
        // closed back onto that same button so keyboard focus never lands
        // on a removed node.
        const [helpOpen, setHelpOpen] = useState(false)
        const helpTriggerRef = useRef(null)
        const mounted = useRef(true)
        useEffect(() => () => { mounted.current = false }, [])

        // Focus management on tab selection: this panel mounts only when its
        // settings tab is selected, and the host keeps focus on its own nav
        // cell — so the first Tab stop would leave the panel entirely (the
        // host sidebar). One frame after mount, move focus to the panel
        // title (tabIndex=-1: a programmatic landing spot, never a tab stop,
        // no visible focus ring for the programmatic move). From there the
        // first Tab enters the panel's own focus chain, which starts at the
        // skip link. The visibility retry covers a host that mounts the
        // section before its container is laid out.
        const titleRef = useRef(null)
        useEffect(() => {
          let frame = 0
          let tries = 0
          const focusTitle = () => {
            const node = titleRef.current
            if (!node) return
            if (node.getClientRects().length === 0) {
              if (tries++ < 10) frame = requestAnimationFrame(focusTitle)
              return
            }
            node.focus()
          }
          frame = requestAnimationFrame(focusTitle)
          return () => cancelAnimationFrame(frame)
        }, [])

        // Skip-link activation: focus the main content container (and bring
        // it into view) without touching the URL hash — the host is an SPA
        // and a hash write would leak into its routing.
        const skipToMain = useCallback(event => {
          event.preventDefault()
          const target = document.getElementById('eh-main')
          if (!target) return
          target.focus({ preventScroll: true })
          target.scrollIntoView({ block: 'start' })
        }, [])

        const closeHelp = useCallback(() => {
          setHelpOpen(false)
          const trigger = helpTriggerRef.current
          if (trigger && typeof trigger.focus === 'function') trigger.focus()
        }, [])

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

        // sr-only live summary: the first thing a screen reader announces —
        // configuration size and recent-run count in one line, refreshed
        // with every poll.
        const summary = !status
          ? t('statusSummaryLoading')
          : (() => {
            const cfg = status.config
            const hooks = cfg && Array.isArray(cfg.hooks) ? cfg.hooks : []
            const events = new Set()
            for (const hook of hooks) for (const event of hook.events) events.add(event)
            const recentRuns = Array.isArray(status.recent) ? status.recent : []
            return t('statusSummaryHead', { hooks: hooks.length, events: events.size, total: EVENT_NAMES.length })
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
              h('h2', { id: 'eh-panel-title', className: 'eh-title', tabIndex: -1, ref: titleRef }, t('title')),
              h('p', { className: 'eh-tagline' }, t('tagline'))),
            h(StatusPill, { status, t }),
          ),
          // The panel's first focusable element: a skip link (visually
          // hidden until focused) that jumps to the main content container.
          h('a', { className: 'eh-skip', href: '#eh-main', onClick: skipToMain }, t('skipToMain')),
          h(
            'div',
            { id: 'eh-main', className: 'eh-main', tabIndex: -1 },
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
                  h(HooksSection, { status, t, onRan: refresh, onHelpClick: () => setHelpOpen(true), helpTriggerRef }),
                  h(EventCodeMap, { status, t }),
                  h(RecentSection, { status, t }),
                  h(DictionarySection, { status, t }))
                : h(React.Fragment, null,
                  // First paint: the instrument tile and section shells render
                  // right away with placeholder numerals, so the fetch swap
                  // keeps the same geometry (no skeleton-to-content layout
                  // jump).
                  h(Overview, { status: null, t, placeholder: true }),
                  h('section', { className: 'eh-sec', 'aria-labelledby': 'eh-sec-hooks', style: { animationDelay: '45ms' } },
                    h('h3', { id: 'eh-sec-hooks', className: 'eh-heading' }, h(SecKick, { n: '01', label: t('hooksHeading') })),
                    h('div', { className: 'eh-empty' }, t('checking'))),
                  h('section', { className: 'eh-sec', 'aria-labelledby': 'eh-sec-recent', style: { animationDelay: '90ms' } },
                    h('h3', { id: 'eh-sec-recent', className: 'eh-heading' }, h(SecKick, { n: '03', label: t('recentHeading') })),
                    h('div', { className: 'eh-empty' }, t('checking')))),
          ),
          h(ConfigHelpDialog, { open: helpOpen, onClose: closeHelp, t }),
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
    // Client half: dictionaries, styles, slot registrations.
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
