# dsh-event-hooks settings panel (Event hooks page): jury score

Estimate, not affiliated with Awwwards. Independent blind critic (critic-13), evidence-only:
25 frames in `/tmp/dsh-ui-final10/shots/` + `measurements.json` (83/83 checks pass), 2026-12-14.
No source, no design docs, no earlier scorecards read. Host-embedded settings panel, so the
rubric is adapted per the brief: Content = "are events / running code / config method / recent
runs clear and credible"; Creativity = "does a recognizable design language and signature
details form inside host constraints"; Design = typography / grid / whitespace / dual theme;
Usability = 3-second orientation / empty states / code readability / interaction feedback /
accessibility / mobile layout.

**The idea, as read from the screen:** a signal desk for the harness — DSH events are cables
that plug into hooks, hooks execute on an executor, and every run leaves a trace on a mono
signal tape; an instrument panel for automation, not a settings form.

**Critic overall: 8.2** (0.4 Design + 0.3 Usability + 0.2 Creativity + 0.1 Content, strict scale)

| Criterion | Score | Evidence |
|---|---|---|
| Design (40%) | 8.2 | `desktop-default.png` + `desktop-default-light.png`: one composed instrument language in both themes — layered hairline cards, 38px primary numeral vs 22px secondary readouts (`measurements.overview_tile`: 38/22, three readouts 3/7 · 10 · 100%), mono square-dot kickers 01–04 (`kickers`: 5×H3, mono, numbers aria-hidden), event→code grid on a 210/306px ratio (`event_code_map.columns`), sparkline timeline close-up `recent-runs-timeline.png` with mono timestamps + square-ended bars. Every detail designed: hover pairs (`h-*`), skip chip (`focus-skip.png`), empty captions (`caption-zero-runs.png` "尚无运行", `未配置` rows), dialog as bottom sheet (`dialog-390.png`). Held below 8.5 by the desktop wire fan (`desktop-default.png`: loose scribbled cable bundle, noisier than the clean mobile bus) and the near-invisible timeline rail at 1x. |
| Usability (30%) | 8.4 | Orientation in <3s: header states the job ("当 DSH 事件发生时运行 Python 或 shell 代码") + live status pill, tile gives the numbers (`desktop-default.png`). Feedback on every action: run-test spinner "运行中…" (`run-test-running.png`), success verdict "成功 · 退出码 0 · 97 MS" (`run-test-success.png`, real run), failure verdict with output pane (`run-test-failure.png`), copy "已复制" + polite live region (`copy-success.png`, `interactions.copy.live`). Accessibility complete: skip link first and visible (`focus-first.png`, `focus-skip.png`), dialog focus trap 8 forwards / 3 backwards, Esc restores (`dialog_focus_trap`), axe 0 WCAG + 0 best-practice in dark/light/mobile/dialog (`axe`), reduced motion 0 animations (`reduced-motion.png`), contrast measured direct (dark 15.03/10.42, light ≥4.5 all targets incl. fail carrier 6.89). Mobile composed, not squished: row-anchored bus (`signal-map-mobile.png`), no overflow (`mobile_bus.docScrollWidth` 390), tap min 27px (`mobile_390.tap_targets`), code wraps ≤2 lines, timeline track 40px. Not 9: no FPS evidence for this panel and the desktop "+4 unwired" fold is text-only with no connection affordance. |
| Creativity (20%) | 8.0 | The signal-desk concept drives layout, motion and the signature moment inside host constraints: the events→HOOKS→EXECUTOR map (`desktop-default.png`), the mobile bus redesign where every wire leaves its own row edge into one fixed-x trunk (`signal-map-mobile.png`, `mobile_bus.stubsFromRowEdge`), idle breathing 6 animations (`signal_map.breathingAnimations`), and the signature tape: sparkline bars + carrier dots + one mono uppercase verdict line (`recent-runs-timeline.png`, `timeline` fields). A crop of any section is recognizable: mono data type, square-dot kickers, hairline rails, carrier dot. The "+4 unwired" fold and the 01–04 kickers are signature details, not template tropes. Below 8.5 because the desktop wire treatment undercuts the bus language the mobile view proves (see fix 1). |
| Content (10%) | 8.0 | Real, specific, credible: event dictionary explains all 7 events in plain Chinese ("回合正常结束，智能体在等你。" etc., `desktop-scrolled.png`); config dialog gives two honest examples and states what the plugin does not do ("它不内置、也不感知该端点", `dialog-desktop.png`); interpreter line names the exact cordis.patch.yml keys (`desktop-default.png`); recent runs are real data (9/9 ok, `real_status`), verdicts show real exit codes and durations; zero-runs branch handled (`caption-zero-runs.png`). No placeholders anywhere. |

| Developer | Score | Evidence |
|---|---|---|
| Semantics/SEO | 7.5 | Panel title is an h2 on mount, kickers are h3 (`focus.title_on_mount`, `kickers.headingTags`), skip link activates `#eh-main` (`focus.skip_activation`), decorative numbering aria-hidden (`kickers.numsHidden`). No audit file for this embedded view (no crawlable page), h1/SEO surface belongs to the host — nothing to earn an 8, nothing broken. |
| Animations/Transitions | 8.0 | Hover answers in the site's own motion, not color-only: primary = 1px lift + 1.5px ring + fill step (`interactions.hover_primary.transform` matrix -1px, boxShadow ring); ghost = underline sweep ::after scaleX 0→1 + border (`hover-ghost*.png`). Idle breathing present; reduced motion freezes everything (`reduced_motion.runningAnimationsPanel` 0). Dialog sheet fades at scroll end (`dialog_fade_390`). |
| Accessibility | 8.5 | axe 0 violations (WCAG + best practice) in dark, light, mobile and dialog contexts; SVG `<text>` color-contrast incomplete is a disclosed axe-core 4.14 limitation with labels measured directly (dark 15.03/10.42, light checks all ≥4.5); skip link first + visible; focus trap + Esc; polite live region for copy and verdict announcements. Not 9: hiddenText under reduced motion not separately measured. |
| WPO | 7.5 | Panel mounts in 510ms (`perf.panelMountMs`, check <3s); CLS attributable to the panel 0.0078 (raw 0.1106 is host composer-seat, attributed per-source in `perf.cls_shift_sources`); console errors 0. No loader (embedded), JS bundle size not measured in this evidence set — the missing size figure caps the row. |
| Responsive | 8.5 | 390px composed: one-row tile (`mobile-default.png`), vertical bus map with full-width rails and no horizontal overflow (`mobile_bus`), tap targets ≥24 (min 27), timeline 40px track continuous (`mobile_timeline`), dialog becomes a bottom sheet with scroll fade (`dialog-390.png`, `dialog_fade_390`). |
| Markup/Meta-data | 7.0 | Accessible names and aria-hidden decoration verified in-panel; OG/twitter/meta/404 are host-scope with no audit artifact for this view — no evidence to score above 7, no defect seen. |

## Strengths

- One language carried through every section and both themes: mono data type, hairline
  cards, square-dot kickers, carrier dots — recognizable from a crop.
- The mobile bus (`signal-map-mobile.png`) is the strongest composition in the set: every wire
  row-anchored, trunk enters the HOOKS rail vertically, no dead zone.
- Feedback is complete and honest: spinner → verdict → output, live regions, copy
  confirmation, zero-runs caption, failure branch all present and measured.
- Accessibility is measured, not claimed: axe 0 in four contexts, contrast direct-measured
  with the SVG limitation disclosed.

## Fixes, most score first

1. [Design + Creativity] `desktop-default.png`: the desktop signal map renders the wires as a
   loose scribbled cable fan; it is the one uncomposed element and it contradicts the clean
   row-anchored bus the mobile view proves (`signal-map-mobile.png`). Rebuild desktop wires as
   the same bus: stub from each event row's right edge into one fixed-x trunk entering the
   HOOKS rail vertically.
2. [Usability] `recent-runs-timeline.png` + `desktop-scrolled.png`: the hairline rail that
   carries row continuity is nearly invisible at 1x (continuity is measured 0 gaps, but the
   eye can't see it). Raise the rail alpha ~10% so the rail reads as a continuous tape without
   instrumentation.
3. [Usability + Design] `desktop-default.png`: the folded "+4 unwired" is dim text only on
   desktop, while mobile gives it a dotted stub (`signal-map-mobile.png`). Give the desktop
   fold the same dotted stub into the trunk so unwired events stay connected to the bus.
4. [Design] `desktop-default.png`: the "rest" frame was captured with a focus ring on
   配置说明; capture rest frames unfocused (the focus style itself is good, `focus-skip.png`).
5. [Content] Two run windows are shown without a clarifier: tile says "近 50 次运行" while the
   timeline header says "近 10 次运行" (`desktop-default.png` vs `recent-runs-timeline.png`).
   Add a one-line caption under the timeline header or align the windows.

## Measured

- Perf: panel mount 510ms; CLS raw 0.1106 with panel-attributable 0.0078 (host composer-seat
  dominates the rest); console_errors 0.
- Accessibility: axe WCAG 0 + best-practice 0 in dark / light / mobile / dialog; 1 incomplete
  (SVG `<text>` color-contrast, axe-core 4.14 known limitation, disclosed; labels direct-
  measured dark 15.03 / 10.42, light all ≥4.5); reduced motion 0 running animations; focus
  trap 8/3 with Esc restore; skip link first tab stop, visible.
- Mobile 390: no horizontal overflow (docScrollWidth 390), tap min side 27px, code clamp 2
  lines, timeline track 40px, rails continuous (9 gaps = 0).
- Interactions: primary hover = lift + ring + fill (transform matrix -1px, ring 1.5px); ghost
  hover = underline sweep + border; copy → "已复制" + polite live region.
- QA: 83/83 checks pass; one REAL run-test click produced the success verdict and the timeline
  bar ratio was measured against the live ring buffer; failure and zero-runs branches are
  injected and disclosed in `measurements.json`.
- Theme: user preference untouched (`theme_policy.all_system` true); light frames come from
  browser colorScheme only.

Not scored: anything stills can't show (how motion feels, sound, real-device FPS).

VERDICT: PASS