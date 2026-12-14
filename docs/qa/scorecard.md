# 127.0.0.1:18766 — Event Hooks Studio / Signal Desk: jury score

Estimate, not affiliated with Awwwards. Independent critic (never saw the code, the design notes or any earlier card), from 2 pages (home, 404) on 2026-12-14.

**The idea, as the critic read it:** a printed telemetry sheet for a push relay — the studio's notifications drawn as a breathing seismograph needle on ruled paper, the event log kept as a ledger, and a 404 that admits the page was never recorded.

**Critic overall: 8.0** (0.4 Design + 0.3 Usability + 0.2 Creativity + 0.1 Content, on the critic's strict scale)

| Criterion | Score | Evidence |
|---|---|---|
| Design (40%) | 8.0 | d-01-hero: serif masthead "Event Hooks / Signal Desk" with vermilion slash over a mono status ledger; cream paper with faint ruled lines; crop-mark panel corners; vertical rail "SEC. 01 / RELAY"; time-axis trace panel; ledger log with dashed TEST chips; dictionary with blue mono event names + vermilion DEFAULT PUSH chips; designed footer colophon (d-07-scroll). Every frame composed on both viewports (m-01…m-06), 404 composed in the same voice (404/d-01-hero), hover/focus details designed (h-01…h-03, k-01…k-04). Not 9: the 404 leaves ~230 px of blank ruled paper above its message (404/d-01-hero, 404/m-01-hero), and secondary mono ink sits near the contrast floor (home report `a11y.contrastNeedsReview: 51`). |
| Usability (30%) | 8.0 | Orientation in under 3 s: masthead ledger + live clock (d-01-hero). Throttled mobile LCP 1012 ms, CLS 0 (home report `mobile.vitals`); scroll 60 fps worst frame 17 ms (`mobile.scrollFps`); no loader (`loaderMs: null`). Keyboard: skip link first and visible (k-01), vermilion focus ring on every stop (k-02…k-04), `noVisibleFocus: []`. Reduced motion complete and calm: flat needle, `reduced.moving: false`, `hiddenText: 0` (r-01-hero). Mobile composed for the hand, no squish (m-01…m-06), `overflowX: false`, `smallTargets: []`. All primary hovers answer with fill + transform, `noHoverChange: []`, `colorOnly: []` (h-01…h-03 + report `hover`). Not 9: the 404 still fires `/api/events` which aborts on navigation (404 report `failed`, summary `errors: 1`), and 51 contrast-needs-review nodes are unverified. |
| Creativity (20%) | 8.0 | One idea specific to the subject, carried through layout, motion and copy: seismograph trace as the push record ("One strike per push. The needle breathes while the desk is idle.", d-01-hero; idle motion true, `desktop.idleMotion`), paper ledger log, printed dictionary, colophon footer (d-07-scroll), and a 404 that extends it ("404 — no such signal", three "never recorded" ledger rows, 404/d-01-hero). Signature moment: the needle; page change is a vermilion sheet-sweep with fade, not a hard cut (d-90-transition-a/b/c). Not 9: the motion vocabulary is one gesture (breathe + sweep); nothing yet reads as a reference interaction. |
| Content (10%) | 8.0 | Real, specific copy with voice, integrated into the design: panel notes, log note "Newest first, last 50 pushes. Rows arrive over the live feed." (d-02-scroll), a genuine YAML hook example with COPY EXAMPLE (d-06-scroll), an event dictionary with real event names and one-line descriptions (d-07-scroll), footer API colophon "GET /api/state · GET /api/events (SSE) · POST /api/test". Local ops console: no marketing content expected, none docked. |

| Developer | Score | Evidence |
|---|---|---|
| Semantics/SEO | 8.0 | audit.txt: 0 FAIL, 0 WARN (1 page crawled — single-page console). Served HTML: `lang="en"`, one `<h1>` per page (home `desktop.h1`, 404 `desktop.h1`), `<main>`, sections with `aria-labelledby`, canonical + unique titles ("Event Hooks Studio — Signal Desk" vs "Page not found — Event Hooks Studio"), real 404 status (curl returns 404). |
| Animations/Transitions | 8.0 | Continuous transition between pages: sweep band + fade across three frames (d-90-transition-a/b/c), return nav settles cleanly (d-91-after-nav, d-92-back). Every pointer target `react: "moves"` with transform changes (report `hover.targets`); `noHoverChange: []`, `colorOnly: []`. Home idle breathes (`idleMotion: true`); 60 fps scroll both viewports. |
| Accessibility | 8.0 | `axeSerious: 0`, `violations: []` on both pages. Skip link first (k-01, `skipLinkFirst: true`); every focus stop visible with a vermilion ring (k-02…k-04); `hiddenText: 0`; nothing moving under reduced motion (`reduced.moving: false`, r-01-hero). Form fields carry real `<label for>` pairs in served HTML (Title/Body), canvas has `role="img"` + descriptive `aria-label`, status region `role="status" aria-live="polite"`. Docked from 9 by `contrastNeedsReview: 51` (home) / 18 (404) — unconfirmed, but a lot of borderline ink. |
| WPO | 8.5 | Throttled mobile: LCP 1012 ms (< 2.5 s), CLS 0 (< 0.05), loadMs 1253, no loader; heaviest page ~106 KB total, JS 34 KB gz, CSS 5 KB gz, fonts 65 (audit.txt); scroll 60 fps, worst frame 17 ms; settled 2914/3422 ms (idle needle, not a long intro). |
| Responsive | 8.0 | m-01…m-06 composed at 390: stacked masthead ledger, two-column status grid, full-width panels, readable log and dictionary; `overflowX: false`, `offenders: []`, `smallTargets: []` on both pages. Docked: at 390 the 404's `<thead>` does not render (404/m-01-hero shows three unlabelled "–" columns although the served HTML has `th scope="col"`). |
| Markup/Meta-data | 8.0 | Served head: viewport, theme-color, description, canonical, `og:type/title/description/image`, `twitter:card`, SVG favicon, font preloads; og:image passes the audit's load check (0 FAIL). Accessible names present on links/buttons (report `keyboard.stops`). |

## Strengths, with evidence

- A recognisable visual language from any crop: paper cream + ruled lines, serif display over mono, vermilion as the only accent (d-01-hero vs m-01-hero).
- The concept survives every state: idle breathing needle (r-01-hero shows the calm reduced-motion version), sweep transition (d-90 frames), 404 as an unrecorded ledger page (404/d-01-hero).
- Interaction answers in the site's own voice: black CTA floods vermilion with a transform (h-01 pair), outline button inverts to vermilion ink (h-02 pair), footer link thickens its underline (h-03 pair).
- Measured craft: 0 axe serious violations, 0 overflow, 0 small targets, 60 fps on a throttled phone, CLS 0, LCP ~1 s.

## Fixes, most score first

1. [Design/Usability] 404/d-01-hero and 404/m-01-hero: ~230 px of blank ruled paper sits between the masthead rule and "404 — no such signal", so the message lands below the first rule instead of with it. Cut the top margin to roughly 8–10 vh (or pull the empty ledger rows up under the paragraph) so the 404 reads as one composed block on desktop and phone.
2. [Accessibility/Design] home report `a11y.contrastNeedsReview: 51`: the secondary mono ink (masthead sub-line, panel notes, legend, status labels, e.g. d-01-hero "DSH-EVENT-HOOKS PUSH RELAY · COLOROS NOTIFICATION CHANNEL") sits near the 4.5:1 floor on #F1ECE1. Darken the secondary ink one step and re-run axe until needs-review drops to a handful; keep the vermilion for accents only.
3. [Responsive] 404/m-01-hero: at 390 the log `<thead>` is not rendered, leaving three unlabelled "– / never recorded / –" columns. Keep the `th` row visible at phone width (10 px caps is enough), or drop the empty table on phones and render the three "never recorded" rows as a plain list.
4. [Usability] 404 report `failed: "[desktop] /api/events net::ERR_ABORTED"` (summary `errors: 1`): the 404 page still opens the event feed, which aborts at navigation. Skip the feed subscription on the 404 route (or swallow the AbortError) so the console stays clean.

## Measured

- Mobile (throttled 4x CPU, slow 4G): LCP 1012 ms home / 568 ms 404; CLS 0 / 0; loadMs 1253 / 966; settledMs 3422 / 3076; scrollFps 60 / 60, worst frame 17 ms; no loader (`loaderMs: null`).
- Desktop: LCP 148 / 156 ms; CLS 0.004 / 0.017; fps 60 / 61 (headless software GPU — floor, not ceiling).
- axe: 0 serious/critical violations on both pages; contrast-needs-review 51 (home), 18 (404).
- Overflow: none (`overflowX: false`, `offenders: []`); small targets: 0.
- Hover: `noHoverChange: []`, `colorOnly: []`; all four targets `react: "moves"` (transform among changed props); `cursorFollower: false`.
- Idle motion: home true (needle breathes at top); 404 false (still page — judged acceptable for an "unrecorded" page).
- Reduced motion: `moving: false`, `hiddenText: 0` on both pages.
- Audit: 0 FAIL, 0 WARN; heaviest page ~106 KB (HTML 3, JS 34 gz, CSS 5 gz, fonts 65, images 0).

Not scored: anything stills can't show — how the needle breathe and the sweep feel in motion, and sound.

VERDICT: PASS