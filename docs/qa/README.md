# QA evidence

Archived evidence from the QA pass over the Signal Desk console (preview
server, port 18766, 2026-12-14). These files are evidence records of that
run — not design claims.

- `audit.txt` — crawler audit output, copied verbatim from the QA run's
  `.shots/audit.txt`: 1 page crawled from the preview server, heaviest page
  ~106 KB (HTML 3, JS 34 gz, CSS 5 gz, fonts 65, images 0), 0 FAIL / 0 WARN.
- `scorecard.md` — the current (third) blind jury scorecard, copied verbatim
  from `.jury/127.0.0.1-18766/scorecard-3.md`: independent critic overall
  8.0/10, all four criteria ≥8.0, VERDICT: PASS.
- `scorecard-previous.md` — the second-round scorecard kept for comparison,
  copied verbatim from `.jury/127.0.0.1-18766/scorecard-2.md`: critic overall
  8.15/10; that card's own jury calibration estimate was ~9.25 (estimate
  only).

The QA screenshots referenced by the scorecards live in `.shots/`, which is
kept out of this repository; the files above are the durable, reviewable
record.