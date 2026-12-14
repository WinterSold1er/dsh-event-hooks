# Event hooks

Runs your Python or shell code when a DSH event happens. The plugin exposes
no public network surface: delivery — phone push, logs, anything else — is
whatever your hooks do. The one exception is the owner-only JSON route set
behind the built-in Settings panel (see [In-DSH UI](#in-dsh-ui)).

## In-DSH UI

The bundle ships a browser half (`client.js`, loaded by the DSH client module
loader) that renders an instrument panel inside the DSH Web GUI:

- **Where**: Settings → **Event hooks** (left-hand navigation), and the
  plugin's page in the Plugins panel shows the same entry.
- **What it shows**: configured hooks with event chips, runtime, timeout and
  a collapsible script preview; the recent-run timeline (last 50 runs from
  the in-memory ring buffer, expandable output tails); the seven-event
  dictionary; and a phone-notification section.
- **Run test** (per hook): `POST /plugin/event-hooks/test` runs that hook
  against a sample payload on the host, records the run in the ring buffer
  (event `test`) and shows ok/exit code/duration inline. The button is
  disabled while the request is in flight.
- **Phone notification**: delivery is not built in — it is your user
  service's job. `service.url` (default `http://127.0.0.1:18765`) points at
  your service (for example the standalone `event-hooks-studio` relay). The
  panel health-checks it every 10 seconds (ONLINE/OFFLINE + latency, click
  to retry), shows a copyable example hook that curls `{{service.url}}/send`,
  and **Send test notification** posts one message through
  `POST /plugin/event-hooks/notify` → `{{service.url}}/send`. If the service
  is down the panel says so; nothing crashes and the plugin never pushes on
  its own.
- **Security**: every route is registered with `auth: 'required'` and the
  handler re-checks `peer.principal.kind === 'owner'` (403 otherwise). The
  browser calls them same-origin; no token leaves the machine. Request
  bodies are capped at 16 KiB; stderr in responses stays clipped to a 300
  character tail.

## Configuration

The bundle validates `config` with a built-in Standard Schema validator (zero
runtime dependencies), so an invalid value fails loudly at load time instead
of being silently ignored.

### service.url

```yaml
service:
  url: http://127.0.0.1:18765
```

The address of your user-side notification service. URL only — the plugin
contains no push logic. The in-DSH panel uses it for the health pill, the
example hook snippet and the test-notification button; hooks that want to
deliver should call it themselves (or any other endpoint you like).

The DSH Settings UI only renders forms for native Schemastery Config schemas.
This plugin's Config is a Standard Schema instead, so `cordis_inspect` →
`Config.listConfigs` reports it as `unsupported` and **no Settings form is
generated for it**. Edit the configuration directly in the bundle patch file
`cordis.patch.yml` (it ships annotated working defaults), then apply the
change: re-enable the plugin row in the Plugins panel (which recomposes the
profile) or restart DSH. This is a deliberate trade-off:
the plugin wants zero runtime dependencies and therefore does not use
schemastery; configuration is validated with Standard Schema instead. Runtime
validation, defaults, and behavior are unaffected — only the Settings form
rendering is.

## Events

| Name | Fires when |
| --- | --- |
| `turn-complete` | a turn ended cleanly and the agent is waiting for you |
| `turn-error` | a turn ended with an error |
| `turn-aborted` | a turn was cancelled |
| `turn-max-tokens` | a step hit its output-token ceiling |
| `turn-blocked` | a turn was blocked |
| `needs-input` | the agent asks a structured question (`ask_user_question`) |
| `needs-approval` | an approval prompt is waiting for you |

Subagent sessions are skipped unless `includeSubagents: true`. Forked turns
(`reason.kind === 'forked'`) are never dispatched.

`turn-aborted` payloads carry a `cancelKind` field (`user`, `parent`, `hook`,
`disposed`, or `legacy`). Note that a DSH host restart cancels active turns
with `hook`/`disposed`, so a subscription to `turn-aborted` should filter on
`cancelKind` itself if it only cares about user-initiated cancellations.
Every hook declares its own `events` list (per-hook default:
`turn-complete`); hooks may subscribe to all seven events.

## User-side notifications

Phone push is no longer built in: the `push` / `notify` config keys and the
WebSocket server were removed in 0.2.0, and `DSH_TITLE` / `DSH_BODY` no
longer carry notification copy. Whatever delivery you want is a hook — call
your own relay, your own API, or ssh into your own phone setup. The example
below calls a user-run relay service; that service is **not** part of this
plugin:

```yaml
hooks:
  - name: phone-notify
    events: [turn-complete, needs-input]
    runtime: shell
    timeoutMs: 5000
    script: |
      curl -sS -m 5 -X POST http://127.0.0.1:18765/send \
        -H 'Content-Type: application/json' \
        -d "{\"title\":\"DSH ${DSH_EVENT}\",\"content\":\"${DSH_SUMMARY}\"}"
```

## Custom hooks

Each hook runs one child process. The event payload arrives as JSON on stdin,
and the same values are mirrored into environment variables:
`DSH_EVENT`, `DSH_SESSION_ID`, `DSH_SESSION_CWD`, `DSH_TURN`, `DSH_REASON`,
`DSH_SUMMARY`, `DSH_TIME`, and `DSH_PAYLOAD` for small payloads.
`DSH_SUMMARY` carries the event's own one-line data (the error message for
`turn-error`, the question text for `needs-input`, the tool and reason for
`needs-approval`, empty otherwise); the old `DSH_TITLE` / `DSH_BODY`
notification-copy variables were removed in 0.2.0.

```yaml
hooks:
  - name: log-turns
    events: [turn-complete, turn-error]
    runtime: python
    timeoutMs: 10000
    env:
      DSH_LOG_FILE: /tmp/dsh-turns.log
    script: |
      import json, os, sys
      payload = json.load(sys.stdin)
      with open(os.environ["DSH_LOG_FILE"], "a", encoding="utf-8") as fh:
          fh.write(json.dumps(payload, ensure_ascii=False) + "\n")

  - name: git-pull-on-complete
    events: [turn-complete]
    runtime: shell
    cwd: /home/csy/Code/example
    script: |
      git status --short
```

Use `file:` instead of `script:` to run a script that already lives on disk;
`file` resolves relative to the plugin directory and receives `args` after the
script path.

## Interpreters and environment

`interpreters.python` and `interpreters.shell` are the exact commands used to
run hooks, so a virtualenv or a non-standard shell needs no PATH juggling:

```yaml
interpreters:
  python: /home/csy/venvs/dsh/bin/python
  shell: /bin/bash
environment:
  HTTPS_PROXY: http://127.0.0.1:7890
```

Hook output is captured and capped at 64 KiB; a non-zero exit, a spawn failure,
or a timeout is logged to the DSH log and never interrupts the agent.

## Recent runs (in-memory, backing the in-DSH panel)

The runtime keeps an in-memory ring buffer of the last 50 hook runs. Each
entry records `{ id, time, event, hook, runtime, ok, code, signal, timedOut,
durationMs, stdoutTail, stderrTail }` (tails clipped to 300 characters);
`runtime.recent()` returns a snapshot (oldest first) and `runtime.recentVersion`
increments on every recorded run. The Settings panel reads it through the
owner-only `GET /plugin/event-hooks/status` route; manual test runs
(`runtime.testRun(name)`) are recorded there too, tagged `event: 'test'`.
