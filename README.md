# dsh-event-hooks

A DeepSeek Harness bundle that runs Python or shell code when DSH events happen
(`turn-complete`, `turn-error`, `turn-aborted`, `needs-input`,
`turn-max-tokens`, `turn-blocked`, `needs-approval`), plus a built-in push
channel that delivers notifications to
the phone through the ColorOS notification hook (`coloros-notification-hook`).

## Files

- `index.js` — host plugin: event subscriptions, notifications, config.
- `lib/executor.js` — child-process runner (stdin JSON, env, timeout, output cap).
- `lib/push-server.js` — WebSocket push hub (`/ws`), HTTP control (`/send`,
  `/status`) and the Studio surface (`/`, `/ui/*`, `/api/state`,
  `/api/events`, `/api/test`).
- `lib/config.js` — normalization and loud validation of the plugin config.
- `lib/text.js` — small text helpers shared by the notification path.
- `ui/` — Event Hooks Studio: static console (HTML/CSS/ESM, GSAP, local fonts).
- `scripts/serve-ui.mjs` — standalone Studio preview server (port 18766).
- `test/` — `node --test` suite: `config.test.mjs`, `executor.test.mjs`,
  `host.test.mjs`, `push-server.test.mjs`, `studio.test.mjs`, `text.test.mjs`.

## Install

Install the directory as a local bundle (DSH **Plugins** → **Add plugin**, or
`plugin_manager` `install_bundle` with this absolute path). The bundle patch
inserts the `event-hooks` row with working defaults.

## Verify

```bash
node --test test/
curl http://127.0.0.1:18765/status          # ws_clients should be 1 with the phone connected
curl -X POST http://127.0.0.1:18765/send \
  -H 'Content-Type: application/json' -d '{"title":"DSH","content":"test push"}'
```

## Studio

With the plugin loaded, open `http://<host>:18765/` for the Signal Desk
console: live trace, event log, phone link with a test-push form, hook
manifest and event dictionary. Without DSH, preview it on port 18766:

```bash
node scripts/serve-ui.mjs
```

## QA evidence

Studio entry point: with the plugin loaded, open `http://127.0.0.1:18765/`
(the standalone preview server on port 18766 serves the same console
without DSH).

The console's QA record is archived in [`docs/qa/`](docs/qa/):

- `docs/qa/audit.txt` — crawler audit: 1 page, heaviest ~106 KB, 0 FAIL / 0 WARN.
- `docs/qa/scorecard.md` — current blind jury scorecard: critic overall
  8.0/10, all four criteria ≥8.0, VERDICT: PASS.
- `docs/qa/scorecard-previous.md` — previous round's scorecard for
  comparison (critic 8.15; that card's own jury estimate ~9.25).

Independent blind reviews: 8.0/10 with all four criteria at or above 8.0
for the current revision (`docs/qa/scorecard.md`). An earlier revision was
scored 8.15/10, with a jury-calibration estimate of about 9.25/10
(`docs/qa/scorecard-previous.md`) — an estimate only, not a guaranteed
score.

See `docs/DETAIL.md` for configuration and hook examples, and `DESIGN.md`
for the console's design record.
