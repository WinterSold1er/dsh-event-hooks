# DSH Web GUI · 「Event hooks / 事件钩子」设置面板: jury score (round 6)

Estimate, not affiliated with Awwwards. Independent critic (blind: screenshots + measurements only, no source/docs/old cards), from 14 evidence frames + `measurements.json` on 2026-12-14. Host-embedded settings panel (width-constrained, dual theme, 390 px mobile) — judged under the adapted brief: Design = typography/grid/whitespace/dual theme; Usability = 3 s orientation / empty state / code readability / action feedback / accessibility / mobile; Creativity = recognizable design language + signature details within host constraints; Content = events, execution code, configuration, recent runs clear and credible.

**The idea, as read from the screen:** a signal board for your DSH — seven lifecycle events stream through a live HOOKS → EXECUTOR diagram into your own Python/shell code, with status, working config examples and run results on one page.

**Critic overall: 8.0** (0.4 Design + 0.3 Usability + 0.2 Creativity + 0.1 Content, strict scale)

| Criterion | Score | Evidence |
|---|---|---|
| Design (40%) | 8.0 | `desktop-default.png`: consistent card system, oversized KPI numerals as typographic anchors (0 钩子 / 0 运行·近 50 次 / 0 事件·共 7 个 / — 成功率), monospace uppercase HOOKS/EXECUTOR nodes, chip pills, dashed empty-state box, green status pill. `desktop-light.png`: light theme fully at parity — diagram, cards and chips all re-tokenized, nothing broken. `mobile-default.png`/`mobile-scrolled.png`: composed at 390 px (horizontal tab strip, 2×2 KPI, vertical diagram). Details designed: 复制 hover border (pixel-diff config-section↔hover-ghost, bbox (507,80,545,107)), focus treatment on 运行测试 (focus↔hook-code-expanded diff bbox (460,1,530,28)). Deductions: diagram event labels at 9 px (`measurements.signal_readability.sig_label_font_px: 9`) — smallest type on the page sits on the signature element; card stacking rhythm is uniform. |
| Usability (30%) | 8.0 | 3 s orientation: header states purpose ("当 DSH 事件发生时运行 Python 或 shell 代码") + status pill + diagram in one view (`desktop-default.png`). Empty state: dashed "尚未配置钩子 —— 请在 cordis.patch.yml 中添加。" plus 未配置 ×7 in the event map (`event-code-map.png`). Code readability: monospace, 4-line collapse with 收起代码 toggle (`hook-code-expanded.png`; `checks.hook-code-collapsed-4-lines` lines:5 → `hook-code-expanded` lines:6). Action feedback: `run-test.png` shows 成功 · 退出码 0 · 31 ms + captured stdout "logged test", and the EXECUTOR node flips 空闲→成功 (`checks.executor-injected`). Accessibility: axe 0 violations dark+light, WCAG+best-practice (`checks.axe-*`), contrast 10.42, reduced motion 0 animations with page complete (`checks.reduced-motion-no-animations`; `reduced-motion.png` ≈ default, panel diff 0.07% in sidebar only). Mobile: scrollWidth=clientWidth=390, smallTargets [] (`checks.mobile-*`). Deductions: primary hover unverified (see fix 1); code lines clip mid-token at 390 px with no scroll cue (`mobile-scrolled.png`, curl line cut at "${DSI). |
| Creativity (20%) | 8.0 | The signal-board concept is specific to the subject and stateful, not decorative: idle breathing is real and measured (`signal-idle.png` ↔ `signal-idle-1s.png` pixel-diff 1.16% across the diagram; `checks.signal-idle-breathing` 16 running animations), it stops dead under reduced motion (`checks.reduced-motion-no-animations` anims []), re-composes vertically at 390 px (`checks.mobile-vertical-viewbox` "0 0 230 252"), and updates on run (HOOKS 0→1, EXECUTOR 空闲→成功, `checks.executor-injected`). The monospace-uppercase signal language carries into KPI numerals, event chips and node boxes — recognizable from a crop, within host constraints. Deduction: the concept drives the diagram + accents but the surrounding page remains conventional stacked cards. |
| Content (10%) | 8.0 | Events are specific and explained: 7 named events each with a plain-Chinese gloss ("回合被取消（payload 带 cancelKind）", "某一步达到输出 token 上限" — `desktop-scrolled.png` top). Execution code is honest and real: two YAML examples with actual curl/python scripts and candid comments ("插件只在事件发生时运行它；它不内置、也不感知该端点") + 复制 actions (`config-section.png`, `hover-ghost.png`). Configuration path is explicit: cordis.patch.yml 'hooks:', interpreters /usr/bin/python3 · /bin/bash with the exact yml keys to change (`desktop-default.png`). Credibility: honest empty data (— 成功率, 未配置 ×7) and a real run verdict with exit code/duration/stdout (`run-test.png`). Deduction: no standalone 最近执行 history section appears in any frame — run evidence exists only inline in the hook card. |

| Developer | Score | Evidence |
|---|---|---|
| Semantics/SEO | 6.0 | No audit/heading/landmark evidence in the provided set (no audit.txt, no report.json). Only semantic signal: axe WCAG 0 violations both themes (accessible names/roles). Starts at 6, no evidence to earn more. |
| Animations/Transitions | 7.0 | Idle breathing proven (`signal-idle` pair diff 1.16%, 16 running anims), reduced-motion halt proven (anims []), 复制 ghost hover border change proven (pair diff). Primary 运行测试 hover unverified: `hover-primary.png` is byte-identical to `focus.png` (sha256 2c1ee6c6…, 0 px diff) — no rest-vs-hover baseline pair. |
| Accessibility | 7.5 | axe 0/0 dark+light, WCAG+best-practice (light incomplete 1, noted); contrast 10.42 for code and pill text; reduced motion: nothing moving, page complete; mobile smallTargets []. Focus treatment confirmed on one stop only (运行测试 button region differs from expanded baseline); no evidence of focus-visible on all stops (复制, 收起代码, tabs, 打开配置文件) or a first focus stop into the panel. |
| WPO | 6.0 | `measurements.json` carries no vitals/loader/FPS fields (embedded panel; stills + DOM probes only). `console_errors: []` is the only performance-adjacent signal. Starts at 6. |
| Responsive | 8.0 | `checks.mobile-no-overflow` scrollWidth 390 = clientWidth 390; `checks.mobile-touch-targets` smallTargets []; `checks.mobile-vertical-viewbox` composed vertical diagram; `mobile-default.png`/`mobile-scrolled.png` read as designed (tab strip, stacked cards), not squished. Minor: code-block clip without scroll cue at 390 px. |
| Markup/Meta-data | 6.0 | Host shell supplies meta; no panel-level audit evidence in the set. Starts at 6. |

## Strengths
- Dual theme is true parity, not an afterthought: `desktop-light.png` re-tokenizes diagram, cards, chips and code blocks cleanly; axe 0/0 in both themes.
- The diagram is a living element with honest states: breathes at idle, freezes under reduced motion, flips 空闲→成功 after a real run with exit code, duration and captured stdout.
- Empty state is designed and instructive everywhere (dashed box with the exact next step; 未配置 ×7; — for unknown success rate) — no fake data.
- Accessibility measured, not claimed: 10.42 contrast, 0 axe violations, 0 animations under reduced motion, no small touch targets.

## Fixes, most score first
1. [Usability / Animations] `hover-primary.png` is byte-identical to `focus.png` (sha256 2c1ee6c6…, 0 px changed): there is no rest-vs-hover evidence that the primary 运行测试 target answers to the pointer. Give it a distinct hover treatment in the panel's own motion language (e.g. background lift + 1 px translate or a stream-glow on the diagram edge) and re-shoot the pair against a true rest baseline.
2. [Usability] `mobile-scrolled.png`: YAML code lines clip mid-token at the right viewport edge (the curl line cuts at `${DSI`) with no affordance that the block scrolls. Add an edge fade/gradient or a visible scroll hint on code blocks at 390 px.
3. [Design] `measurements.signal_readability.sig_label_font_px: 9`: the 9 px event labels are the smallest text on the page and they sit on the signature element. Raise to ≥11 px (scale with the vertical viewBox on mobile) while keeping the measured 10.42 contrast.
4. [Content / Usability] No 最近执行 history section is visible in any frame; the data clearly exists (run-test verdict + stdout). Once runs accumulate, show a compact recent-runs list (time · hook · exit code · duration) so the panel's "recent runs" promise is visible on screen, not only inline.
5. [Accessibility] Focus evidence covers only the 运行测试 stop (focus↔hook-code-expanded diff bbox (460,1,530,28)). Verify focus-visible rings on every stop (复制, 收起代码, settings tabs, 打开配置文件) and make the first Tab stop land inside the panel.

## Measured
- axe: dark WCAG 0 / best-practice 0; light WCAG 0 (incomplete 1) / best-practice 0 (`checks.axe-*`, `axe_wcag`, `axe_best_practice`).
- Contrast: code_text 10.42, pill_text 10.42; signal label contrast 10.42 at 9 px (`contrast_dark`, `signal_readability`).
- Mobile 390: scrollWidth 390 = clientWidth 390 (no overflow); smallTargets []; vertical diagram viewBox "0 0 230 252" (`checks.mobile-*`).
- Reduced motion: 0 running animations, page complete (`checks.reduced-motion-no-animations`; frame diff vs default confined to sidebar, 0.07%).
- Idle motion: 16 running animations; `signal-idle` ↔ `signal-idle-1s` pixel diff 1.16% over the diagram.
- Hover/focus pixel diffs: 复制 ghost border change 0.10% (bbox (507,80,545,107)); 运行测试 focus-region change 0.22% (bbox (460,1,530,28)); hover-primary vs focus 0.00% (identical frames — see fix 1).
- Run feedback: "成功 退出码 0 · 31 ms" + stdout "logged test" (`checks.run-test-verdict`); executor injected "python | 成功" (`checks.executor-injected`).
- Integrity: console_errors []; dangling control refs []; KPI font sizes unmeasured (null — no evidence claimed).
- Not in evidence, not scored: LCP/CLS/FPS/loader (no vitals fields for this embedded panel), heading/landmark audit, page transitions.

Not scored: anything stills can't show (how motion feels, sound).

VERDICT: PASS