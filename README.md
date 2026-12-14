# dsh-event-hooks

A DeepSeek Harness bundle that runs Python or shell code when DSH events
happen (`turn-complete`, `turn-error`, `turn-aborted`, `turn-max-tokens`,
`turn-blocked`, `needs-input`, `needs-approval`). The plugin is a pure host
event-hook engine: it listens for DSH events and runs the code you configure.
Its only network surface is an owner-only JSON route set
(`/plugin/event-hooks`) that backs the built-in Settings panel — see
[In-DSH UI](#in-dsh-ui).

## In-DSH UI

The plugin renders a panel inside the DSH Web GUI — no separate web page:

- **Settings → Event hooks** (sidebar entry, also visible on the plugin's
  page in the Plugins panel).
- The panel shows: a lightweight status chip (listening · N hooks), an
  overview KPI grid (hook count, covered events, recent runs, success rate),
  a signal diagram (seven events → HOOKS → EXECUTOR, the EXECUTOR node shows
  the configured interpreters and the last-run verdict), the Hooks list with
  each hook's code visible (first lines by default, expandable) and an inline
  **Run test** result, an Event → code map (which hooks handle which event,
  with the script's first line), the recent-run timeline (last 50, from the
  in-memory ring buffer), the event dictionary, and a **How to configure**
  (配置说明) dialog — opened from the Hooks heading — holding the copyable
  hook examples; the home page itself shows no example code.
- All panel data flows over owner-only routes (`peer.principal.kind ===
  'owner'`, otherwise 403); the browser calls them same-origin with its
  session cookie.

## Files

- `index.js` — host plugin: event subscriptions, hook dispatch, config.
- `client.js` — browser half: the Settings panel (ModuleLoader factory,
  no dependencies, host theme tokens only).
- `lib/executor.js` — child-process runner (stdin JSON, env, timeout, output cap).
- `lib/config.js` — normalization and loud validation of the plugin config.
- `lib/text.js` — small text helpers.
- `lib/ui-routes.js` — owner-only JSON routes for the panel
  (`/plugin/event-hooks`: status / test).
- `test/` — `node --test` suite: `config.test.mjs`, `executor.test.mjs`,
  `host.test.mjs`, `text.test.mjs`, `ui-routes.test.mjs`, `client.test.mjs`,
  `patch.test.mjs` (the shipped `cordis.patch.yml` must stay loadable by the
  real `normalizeConfig` — with an empty `hooks:` list),
  `forward-events.test.mjs` (the documented example hook in `docs/DETAIL.md`
  must really deliver the envelope to a local sink when run with python).

## Install

Install the directory as a local bundle (DSH **Plugins** → **Add plugin**, or
`plugin_manager` `install_bundle` with this absolute path). The bundle patch
inserts the `event-hooks` row **with an empty `hooks:` list**: the plugin
ships no hook of its own and never makes a network request on your behalf.
Hooks are code you configure — add entries under `hooks:` yourself. Put
machine-specific setups (a personal delivery endpoint, a personal app
package) in your local profile layer
(`~/.dsh/profiles/<profile>/cordis.patch.yml`), not in this repository;
generic examples with placeholder values live in `cordis.patch.yml` and
[docs/DETAIL.md](docs/DETAIL.md). The plugin does not provide, start, or
know about whatever service your hooks talk to, and a failing hook never
affects DSH.

## Verify

```bash
node --test test/
```

## QA evidence

Independent blind jury review of the built-in Settings panel (evidence-only,
fresh critic, no code access, round 10): **8.20/10** — Design 8.2 /
Usability 8.4 / Creativity 8.0 / Content 8.0, PASS. Full scorecard with
per-criterion evidence: [`docs/qa/scorecard.md`](docs/qa/scorecard.md).

## Hook examples (your code)

Hooks are code you configure — the plugin only runs them when an event
fires, and the repository ships no active hook (`hooks:` is an empty list).
Whatever an endpoint, service, or delivery setup a hook talks to is yours;
the plugin neither ships nor knows about it. Every example below is
user-side code with **placeholder** values (`http://127.0.0.1:8080/send`,
`com.example.app`) — replace them with your own.

- Forward an event to your own local endpoint (a service you run yourself;
  the plugin does not provide or start it). A full python example that POSTs
  the rich notification envelope — `title`, `content`, `subText`,
  `targetPackage`, `launchPackage`, `channelId`, `channelName`,
  `importance`, `source`, plus `clickUrl` only when explicitly configured —
  lives in [docs/DETAIL.md](docs/DETAIL.md#hook-examples-your-code), together
  with the field-by-field contract (meaning, default behavior, and the
  `clickUrl` trade-off: setting it overrides "tap opens the app" and jumps
  to whatever can handle the URL scheme).

- A generic hook with no network involved (append one line per event):

  ```python
  import json, sys
  payload = json.load(sys.stdin)
  with open('/tmp/dsh-hooks.log', 'a', encoding='utf-8') as fh:
      fh.write(json.dumps(payload, ensure_ascii=False) + '\n')
  ```

### What hooks receive

The event payload arrives as JSON on stdin and is mirrored into `DSH_*`
environment variables: `DSH_EVENT`, `DSH_SESSION_ID`, `DSH_SESSION_CWD`,
`DSH_TURN`, `DSH_REASON`, `DSH_SUMMARY`, `DSH_TIME`, and `DSH_PAYLOAD` for
small payloads. `DSH_SUMMARY` carries the event's own one-line data (the
error message, the question text, the tool and reason).

## Recent runs (backing the in-DSH panel)

`createRuntime` keeps an in-memory ring buffer of the last 50 hook runs. Each
entry is `{ id, time, event, hook, runtime, ok, code, signal, timedOut,
durationMs, stdoutTail, stderrTail }` (tails clipped to 300 characters); the
runtime exposes `recent()` (a snapshot, oldest first) and an incrementing
`recentVersion`. The Settings panel reads it through the owner-only
`GET /plugin/event-hooks/status` route; manual test runs are recorded there
too, tagged with the event name `test`.

See `docs/DETAIL.md` for configuration and hook examples.
