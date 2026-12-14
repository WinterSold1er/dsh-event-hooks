# dsh-event-hooks

A DeepSeek Harness bundle that runs Python or shell code when DSH events
happen (`turn-complete`, `turn-error`, `turn-aborted`, `turn-max-tokens`,
`turn-blocked`, `needs-input`, `needs-approval`). The plugin is a pure host
event-hook engine: it ships no delivery channel of its own. Its only network
surface is an owner-only JSON route set (`/plugin/event-hooks`) that backs the
built-in Settings panel — see [In-DSH UI](#in-dsh-ui).

## In-DSH UI

The plugin renders a panel inside the DSH Web GUI — no separate web page:

- **Settings → Event hooks** (sidebar entry, also visible on the plugin's
  page in the Plugins panel).
- The panel shows the configured hooks (events, runtime, timeout, script
  preview), a **Run test** button per hook, the recent-run timeline (last 50,
  from the in-memory ring buffer), the event dictionary, and a phone
  notification section wired to your user service.
- **Service URL** (`service.url` config, default `http://127.0.0.1:18765`):
  the address of your own notification service (for example the standalone
  `event-hooks-studio` relay). The panel health-checks it (ONLINE/OFFLINE +
  latency), quotes it in a copyable example hook, and **Send test
  notification** delivers one real message through it. The plugin never
  pushes by itself — delivery stays your service's job.
- All panel data flows over owner-only routes (`peer.principal.kind ===
  'owner'`, otherwise 403); the browser calls them same-origin with its
  session cookie.

## Breaking change in 0.2.0

The built-in phone push channel is gone. Removed: the WebSocket push server,
the ColorOS delivery path, the Signal Desk web console (`ui/`, served at port
18765) and the `push` / `notify` config keys.
Phone notifications are now a user-side concern — configure a hook that runs
whatever delivery command you like (see [User-side
notifications](#user-side-notifications)). The `DSH_TITLE` / `DSH_BODY`
environment variables are gone too; `DSH_SUMMARY` replaces them with the
event's own data — the plugin has no notification copy. The console and the
relay live on in the standalone `event-hooks-studio` service, which you run
yourself; this plugin neither provides nor starts it.

## Files

- `index.js` — host plugin: event subscriptions, hook dispatch, config.
- `client.js` — browser half: the Settings panel (ModuleLoader factory,
  no dependencies, host theme tokens only).
- `lib/executor.js` — child-process runner (stdin JSON, env, timeout, output cap).
- `lib/config.js` — normalization and loud validation of the plugin config.
- `lib/text.js` — small text helpers.
- `lib/ui-routes.js` — owner-only JSON routes for the panel
  (`/plugin/event-hooks`: status / test / notify).
- `test/` — `node --test` suite: `config.test.mjs`, `executor.test.mjs`,
  `host.test.mjs`, `text.test.mjs`, `ui-routes.test.mjs`, `client.test.mjs`.

## Install

Install the directory as a local bundle (DSH **Plugins** → **Add plugin**, or
`plugin_manager` `install_bundle` with this absolute path). The bundle patch
inserts the `event-hooks` row with working defaults.

## Verify

```bash
node --test test/
```

## QA evidence

Independent blind jury review of the in-DSH Settings panel (evidence-only,
fresh critic, no code access): **8.06/10** — Design 8.0 / Usability 8.2 /
Creativity 8.0 / Content 8.0. Full scorecard with per-criterion evidence:
[`docs/qa/scorecard.md`](docs/qa/scorecard.md).

The old "Studio" (Signal Desk console + push relay, previously scored 8.0 /
9.25 while it lived inside this plugin) is no longer part of the plugin — it
was split out into the standalone
[`event-hooks-studio`](https://github.com/WinterSold1er/event-hooks-studio)
repository, a user-side service you run yourself.

## User-side notifications

The plugin delivers nothing anywhere. Every event can run any number of
hooks, so any delivery you want is one hook away:

- A shell hook calling your own relay service — for example the standalone
  `event-hooks-studio` service you run yourself (that is **your** service,
  not part of this plugin; the plugin does not ship or start it):

  ```bash
  curl -X POST http://127.0.0.1:18765/send \
    -H 'Content-Type: application/json' \
    -d '{"title":"DSH 会话完成","content":"..."}'
  ```

- A Python hook calling your own API:

  ```python
  import json, sys, urllib.request
  payload = json.load(sys.stdin)
  req = urllib.request.Request(
      "https://your-relay.example/notify",
      data=json.dumps({"title": "DSH", "content": payload.get("summary", "")}).encode(),
      headers={"Content-Type": "application/json"},
  )
  urllib.request.urlopen(req, timeout=5)
  ```

- `ssh phone 'cmd notification post ...'` — your own phone solution.

### What hooks receive

The event payload arrives as JSON on stdin and is mirrored into `DSH_*`
environment variables: `DSH_EVENT`, `DSH_SESSION_ID`, `DSH_SESSION_CWD`,
`DSH_TURN`, `DSH_REASON`, `DSH_SUMMARY`, `DSH_TIME`, and `DSH_PAYLOAD` for
small payloads. `DSH_SUMMARY` carries the event's own one-line data (the
error message, the question text, the tool and reason) — with the push
channel removed there is no built-in notification copy, and the old
`DSH_TITLE` / `DSH_BODY` variables are gone.

## Recent runs (backing the in-DSH panel)

`createRuntime` keeps an in-memory ring buffer of the last 50 hook runs. Each
entry is `{ id, time, event, hook, runtime, ok, code, signal, timedOut,
durationMs, stdoutTail, stderrTail }` (tails clipped to 300 characters); the
runtime exposes `recent()` (a snapshot, oldest first) and an incrementing
`recentVersion`. The Settings panel reads it through the owner-only
`GET /plugin/event-hooks/status` route; manual test runs are recorded there
too, tagged with the event name `test`.

See `docs/DETAIL.md` for configuration and hook examples.
