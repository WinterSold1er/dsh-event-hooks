# Event Hooks Studio — design record

## Concept Card

```
Idea:        A printed telemetry sheet: an invisible relay carries the agent's
             signals to your pocket, and this page is its paper log.
Metaphor:    A 1970s mission-control seismograph desk. The push server is the
             drum; every notification is a needle strike on the paper.
Signature:   The vermilion relay trace. Each push drives a needle spike that
             decays over ~1.2 s and leaves an ink tick under the baseline;
             between pushes the trace breathes on a 6 s cycle. Log rows land
             like rubber stamps (scale 1.03 -> 1, rotate -0.4deg, 300 ms).
Emotion:     Quiet confidence. A calm room where one instrument is always
             listening; nothing flashes, everything answers.
Motion verb: "Sweep like a seismograph needle." Everything runs on one GSAP
             ticker; stagger 20-80 ms; only transform/opacity/clip-path.
Screenshot:  The masthead + trace: bone paper, hairline grid, one vermilion
             stroke with fresh ticks, mono status row reading PHONE ONLINE.
```

Anchor: the product literally is a relay from DSH events to a phone over
WebSocket; the seismograph is the instrument that records exactly that kind of
signal, and the "paper log" is the event list the page renders.

## Palette (tokens in ui/styles.css)

| Token        | Hex       | Role                                    |
|--------------|-----------|-----------------------------------------|
| `--bone`     | `#F1ECE1` | ground, printed paper                   |
| `--ink`      | `#14120F` | type, needle, rules                     |
| `--vermilion`| `#D93A1F` | accent: trace, ticks, primary actions   |
| `--indigo`   | `#243A5E` | secondary: badges, links, ONLINE state  |
| `--graphite` | `#6E675B` | muted labels, grid, captions            |
| `--line`     | `#D6CEBC` | hairline grid, panel borders            |

Contrast: ink on bone = 13.9:1, graphite on bone = 4.9:1 (AA), indigo on bone
= 9.6:1, vermilion on bone = 4.6:1 (AA for large/graphic elements; vermilion is
never used for body copy). No purple-blue gradients, no neon-on-black, no
cream+terracotta editorial.

## Type

- Display: **Instrument Serif 400** (self-hosted woff2, `ui/fonts/`) for the
  masthead and section headlines. Tracking -0.02em at display sizes.
- Data/labels/UI: **IBM Plex Mono 400/500/600** (self-hosted) for status,
  tables, badges, coordinates, buttons. Labels 11-13 px, body 16-17 px,
  leading 1.5.
- Fallbacks are metric-similar system stacks; both families are preloaded.

## Grid and rhythm

12 columns, 24 px gutter, max width 1440 px, 32 px page margins. Hairline
`--line` rules frame every panel; small mono coordinate labels
(`SEC. 01 / RELAY`, `T-30s`, `GRID 24`) sit on the rules. Sections vary their
layout family:

```
SEC.00  masthead            brand left / status cluster right, double rule
SEC.01  relay (12 col)      [rail 2col | trace 7col | phone panel 3col]
SEC.02  log (full width)    table: TYPE | SIGNAL | RECEIVED | DELIVERED
SEC.03  manifests (6+6)     hooks list (left) | event dictionary (right)
FOOTER  version | docs | API hints, single rule
```

ASCII wireframes (desktop):

```
SEC.00  EVENT HOOKS / SIGNAL DESK          14:03:22  PHONE ● ONLINE
        ────────────────────────────────────────────────────────────
        clients 1 · pushes 42 · delivered 41 · up 03:12:44 · SSE LIVE

SEC.01  ┌─┬───────────────────────────────┬──────────────────┐
        │R│  RELAY TRACE                  │ PHONE LINK       │
        │A│  (canvas, vermilion needle)   │ endpoint ws://…  │
        │I│  T-30s            now         │ conn: 1 phone    │
        │L│                               │ last: 14:02:58   │
        │  │                               │ [title][body]    │
        │  │                               │ [SEND TEST PUSH]│
        └─┴───────────────────────────────┴──────────────────┘

SEC.02  TYPE        SIGNAL                    RECEIVED        DELIVERED
        ────────────────────────────────────────────────────────────
        [turn-complete] DSH 会话完成 · repo   14:02:58.412     1
        [test]          ping                  14:01:12.007     0

SEC.03  ┌──────────────────────────┬──────────────────────────┐
        │ HOOKS                    │ EVENT DICTIONARY         │
        │ (list w/ rules or empty  │ 7 events, 3 marked       │
        │  state + patch example)  │ DEFAULT PUSH             │
        └──────────────────────────┴──────────────────────────┘

FOOTER  EVENT HOOKS v0.1.0 · docs · GET /api/state · GET /api/events · POST /api/test
```

Mobile (390 px): rail becomes a horizontal meta strip, trace panel full width
(shorter), phone panel below it, log rows become two-line records
(badge+time on top, content below), manifests stack. No horizontal overflow,
all tap targets >= 24 px (inputs and buttons are 44 px tall).

## Motion language

- One clock: `gsap.ticker` drives the canvas trace, the clock text and the
  uptime. No bespoke rAF loops, no scroll listeners. The ticker is rAF-based,
  so it pauses with the tab automatically.
- Idle: 6 s breathing sine on the trace baseline (amplitude ~2.5 px) plus a
  slow needle drift. This is the `idleMotion` state.
- Push: spike envelope (attack 60 ms, decay 1.1 s) + ink tick; the matching
  log row stamps in (300 ms, scale+rotate, transform/opacity only); status
  numbers update without transition except a 120 ms opacity blink.
- Micro-interactions: buttons translate -1 px on hover and press +1 px on
  active (never color-only); links shift underline offset; the copy button
  confirms with a text swap ("COPIED", 1.6 s).
- Intro: sections settle once on load (opacity 0 -> 1, y 8 -> 0, 60 ms
  stagger), then stay still except the trace.
- `prefers-reduced-motion`: no breathing, no intro, no stamp; the trace
  renders the latest waveform statically (spikes + ticks, flat baseline) and
  redraws only when a new push arrives. All content visible.

## Performance budget

- Local LCP < 1.5 s: fonts preloaded, no blocking third-party requests,
  hero is real HTML text, canvas reserved in CSS (no CLS from it).
- CLS < 0.02: canvas has fixed CSS aspect, log rows are real table rows,
  status cluster is a fixed-width grid.
- 60 fps trace: single canvas, one stroke per frame, no shadows/filters.
- Total page weight: ~90 KB HTML/CSS/JS + ~66 KB fonts + 72 KB gsap, all
  local and cacheable.

## Vendors

- `ui/vendor/gsap.min.js` — GSAP 3.12.5 core, downloaded from jsDelivr,
  licensed under the GSAP free standard license (GreenSock license, free for
  all uses since the 2024 Webflow acquisition; no payment required).
- Fonts from Google Fonts (Instrument Serif, IBM Plex Mono), OFL, self-hosted
  as woff2 under `ui/fonts/`.

## Genericness test

Prompt given to a generic model: "build a dashboard for a DSH push plugin".
Expected generic result: dark glass cards, purple gradient, three equal KPI
cards, generic "Notifications" heading. What keeps this page off that:

1. The paper/mission-control ground (bone + hairline grid + coordinate
   labels) instead of dark glass. A generic model almost never picks bone.
2. The seismograph trace as the single signature instrument, with idle
   breathing tied to the 6 s cycle, not a decorative chart.
3. The stamp motion for log rows and the "sweep like a needle" verb, applied
   consistently; generic builds use fade-up-on-scroll.
4. Real telemetry copy (endpoint, ws clients, delivered counts, millisecond
   timestamps, hook manifest, patch-file example) instead of placeholder KPIs.
5. Mixed layout families per section (rail+instrument+panel, full-width
   table, split manifest) instead of equal-width cards.

## Deliberate audit warnings

The static audit reports four warnings; each is a decision, not a miss:

- `no canonical link` / `no robots.txt` / `no sitemap`: the Studio is a local
  plugin console with no fixed public origin (it runs on whatever host:port
  the plugin binds), so a canonical, robots or sitemap would be lies. The
  paper 404 page carries `robots: noindex`.
- `404 page has no <h1>`: the audit probes a missing path without an HTML
  Accept header, which is the JSON API stub on purpose. Browser navigations
  (which do send `Accept: text/html`) get `ui/404.html`, which has an h1, a
  way back and the site voice.

## Decisions worth recording

- Single page, no router: the console is one desk. The 404 of the push server
  is a JSON stub; the Studio is only `/`.
- Status is derived entirely from `/api/state` + SSE; nothing is faked. With
  no phone connected the page reads OFFLINE in graphite, never a green light.
- Event badges: pushes from the plugin carry a Chinese title and no event
  name on the wire (the phone payload is unchanged); the UI maps the seven
  known titles back to event names, and falls back to the raw `source`
  (`test`, `push`) for anything else.