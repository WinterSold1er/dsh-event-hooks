# Event Hooks / Signal Desk (127.0.0.1:18766): jury score

Estimate, not affiliated with Awwwards. Independent critic (blind: screenshots + measurements + audit only), from 2 page types (home, 404) on 2026-12-14. Audit crawled 1 page (home); 404 status/semantics verified by curl.

**The idea, as the critic read it:** a local ops console rendered as a printed paper telemetry sheet — a "signal desk" where a vermilion needle trace breathes while idle and every push is logged on ruled paper.

**Critic overall: 8.15** (0.4 Design + 0.3 Usability + 0.2 Creativity + 0.1 Content, on the critic's strict scale)
**Jury estimate: about 9.25** (critic + 1.1, measured on two recent Sites of the Day) — estimate only; the developer areas get no jury estimate.
**Band, from the estimate:** Site of the Day range (7.2 and up)

| Criterion | Score | Evidence |
|---|---|---|
| Design (40%) | 8.0 | d-01-hero: masthead in split roman/italic serif with a vermilion slash on ruled cream paper; status row as a printed telemetry strip; vertical side labels ("SIGNAL DESK · PAPER LOG", "SEC. 01 / RELAY") give an editorial system. d-06-scroll: corner ticks on paper cards, dashed TEST badges, outlined DEFAULT PUSH badges — details designed at every stop, including hover (h-01-hover: black button inverts to vermilion, not a color swap) and focus (k-02/k-04: vermilion outline on input and button). 404/d-01 carries the same voice. Points held back: 404/d-01-hero and 404/m-01 leave the lower half of the sheet blank ruled paper — the one frame that reads unfinished; the trace plot at rest (d-01-hero) is ~65% empty with a single thin line. |
| Usability (30%) | 8.5 | summary.json: mobile.vitals LCP 1004 ms, CLS 0; mobile.scrollFps 60 (desktop 60, worstFrameMs 17); skipLinkFirst true with a styled skip tab (k-01-focus); keyboard.noVisibleFocus 0 across 6 stops (home report.json); reduced.hiddenText 0, reduced.moving false (r-01-hero: needle calms to a flat line, page complete); overflowX false, smallTargets 0 on both pages. d-90-transition-a shows a mid-page vermilion sheet-sweep, not a hard cut. Orientation in under 3 s: d-00-firstpaint is fully composed (clock, status grid, trace, log headers all painted). |
| Creativity (20%) | 8.0 | The paper-telemetry concept drives layout (SEC. 01 / RELAY sections, paper cards with corner ticks in d-01/d-06), motion (idleMotion true — the needle "breathes while the desk is idle", d-01 vs d-02 vs d-91 phase shift; sheet-sweep transition d-90-a) and a signature moment (the relay trace with "NEEDLE STRIKE / RECORDED TICK" legend). The voice is untransferable to another brand: "One strike per push", "404 — no such signal", "this page was never recorded on the log" (404/d-01). Held at 8, not 9: the Hook manifest / Event dictionary panels (d-06-scroll) are conventional documentation cards that don't carry the relay idea, and the paper-editorial genre is a known one. |
| Content (10%) | 8.0 | Specific copy with voice and real substance: event dictionary with real event names and one-line outcomes (turn-max-tokens "A step hit its output-token ceiling", d-06-scroll); a real YAML hook manifest with COPY EXAMPLE; log rows that admit failure honestly ("No phones connected; pushes publish but deliver to nobody", d-02-scroll); footer with the actual API routes (d-07-scroll). No placeholder, no stock imagery. Held at 8: the manifest's "No hooks configured" empty state (d-06) is honest but thin. |

| Developer | Score | Evidence |
|---|---|---|
| Semantics/SEO | 8.5 | audit.txt: 0 FAIL / 0 WARN on the crawled page; curl: lang="en", single h1.brand-line, canonical, meta description, unique 404 title ("Page not found — Event Hooks Studio") with robots noindex and a real HTTP 404. Audit covered only 1 page, so per-page uniqueness beyond home/404 is unverified. |
| Animations/Transitions | 8.5 | d-90-transition-a/b: continuous sheet-sweep between pages (vermilion band mid-transition, not a fade); hover.targets all react "moves" with noHoverChange [] and colorOnly [] (home report.json); idleMotion true with visible phase shift across d-01/d-02/d-91; scrollFps 60, worstFrameMs 17. |
| Accessibility | 8.5 | a11y.violations [] serious 0 on both pages; skipLinkFirst true; noVisibleFocus 0 / invisibleFocus 0; reduced.hiddenText 0 and reduced.moving false (r-01-hero calm). a11y.contrastNeedsReview 51 is informational — small mono greys on cream were not resolvable from stills. |
| WPO | 9.0 | mobile.vitals LCP 1004 ms (< 2.5 s), CLS 0; no loader (loaderMs null); audit heaviest page ~106 KB total, JS 34 KB gz, CSS 5 KB gz, fonts 65 KB; mobile.scrollFps 60 under 4x CPU + slow 4G. Every row threshold met with an order of magnitude to spare. |
| Responsive | 8.5 | overflowX false and smallTargets 0 on both pages; m-01-hero: phone layout composed — 2-col status grid, stacked cards, full-width form (m-03-scroll); m-06-scroll: footer restacks cleanly. Held at 8.5: 404/m-01 is top-aligned with ~60% blank paper below the footer. |
| Markup/Meta-data | 8.5 | curl head: og:type/title/description, og:image /ui/og.svg loads (200 image/svg+xml), twitter:card, favicon.svg 200, viewport, theme-color, font preloads. Accessible names present (keyboard.stops all labelled). |

## Fixes, most score first

1. [Design] 404/d-01-hero + 404/m-01: below the return link the sheet is blank ruled paper — on mobile ~60% of the frame. Compose the lower half: either vertically center the 404 block in the sheet, or stamp the last three log rows under it in faded "never recorded" type so the paper reads intentional.
2. [Design/Usability] home/d-01-hero: the trace plot sits ~65% empty with one thin line at rest; a first-time visitor can read it as an empty chart. Draw the "RECORDED TICK" marks the legend promises as faint vertical ticks at T-30s / T-15s / NOW, or cut the plot height ~30% so the needle occupies the frame.
3. [Creativity] d-06-scroll: Hook manifest and Event dictionary are conventional doc cards. Carry the relay idea into them — render DEFAULT PUSH as a rotated rubber-stamp, give the manifest card a perforated top edge.
4. [Content] d-06-scroll: "No hooks configured" is honest but thin; show the last hook run or the SSE handshake result inside the manifest panel so the empty state still reports the desk's state.
5. [Accessibility] home report.json a11y.contrastNeedsReview 51: verify 12–13 px mono grey on cream (#F1ECE1 family) against WCAG AA; darken the greys used in labels (ENDPOINT, TYPE, RECEIVED) if needed.

## Measured

- Mobile (4x CPU, slow 4G): LCP 1004 ms, CLS 0, scrollFps 60; desktop scrollFps 60, worstFrameMs 17.
- Loader: none (loaderMs null). settledMs 2791 desktop / 3418 mobile (intro settle, not a loader).
- axe: 0 violations, 0 serious on both pages; contrastNeedsReview 51 (home) / 11 (404), informational.
- Overflow: false both pages; smallTargets 0; offenders [].
- Hover: noHoverChange [], colorOnly [] — all 4 tested primary targets react with transform + fill/underline (h-01, h-02, h-03, 404 h-01).
- Idle motion: home idleMotion true (needle breathes); 404 idleMotion false (static sheet, acceptable for an error page).
- Reduced motion: hiddenText 0, moving false; r-01-hero shows the needle calmed to a flat line.
- Audit: 0 FAIL / 0 WARN (1 page crawled); real HTTP 404 with noindex verified by curl.

Not scored: anything stills can't show (how motion feels, sound).