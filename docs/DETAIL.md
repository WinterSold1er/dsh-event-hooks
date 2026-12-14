# Event hooks

Runs your Python or shell code when a DSH event happens. The plugin is a pure
event-hook engine: it listens for DSH events and runs the code you configure.
The only network surface is the owner-only JSON route set behind the built-in
Settings panel (see [In-DSH UI](#in-dsh-ui)).

## In-DSH UI

The bundle ships a browser half (`client.js`, loaded by the DSH client module
loader) that renders an instrument panel inside the DSH Web GUI:

- **Where**: Settings → **Event hooks** (left-hand navigation), and the
  plugin's page in the Plugins panel shows the same entry.
- **What it shows**: a lightweight status chip (listening · N hooks); an
  overview KPI grid (hook count, covered events, recent runs, success rate);
  a signal diagram — seven events fan into the HOOKS node, one link carries
  the trunk to the EXECUTOR node, which shows the configured interpreters
  (python / shell) and the last-run verdict (idle when nothing has run); the
  Hooks list, where every hook shows its events, runtime, timeout, enabled
  state and its code (monospace, first lines by default, expandable with
  "View full code") plus an inline **Run test**; an Event → code map (every
  event with the hooks that handle it and the script's first line, or
  "not configured"); the recent-run timeline (last 50 runs from the
  in-memory ring buffer, expandable output tails); the seven-event
  dictionary; and a Configuration section with copyable hook examples.
- **Run test** (per hook): `POST /plugin/event-hooks/test` runs that hook
  against a sample payload on the host, records the run in the ring buffer
  (event `test`) and shows ok/exit code/duration inline. The button is
  disabled while the request is in flight.
- **Security**: every route is registered with `auth: 'required'` and the
  handler re-checks `peer.principal.kind === 'owner'` (403 otherwise). The
  browser calls them same-origin; no token leaves the machine. Request
  bodies are capped at 16 KiB; stderr in responses stays clipped to a 300
  character tail.

## Configuration

The bundle validates `config` with a built-in Standard Schema validator (zero
runtime dependencies), so an invalid value fails loudly at load time instead
of being silently ignored.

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

Hooks are declared under `hooks:` — see the Examples section below and the
annotated block in `cordis.patch.yml`.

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

## Hook examples (your code)

Whatever a hook talks to — an endpoint, a service, a delivery setup — is
code and infrastructure you configure yourself; the plugin only runs the
script when an event fires and neither ships nor knows about the endpoint.
The examples below are user-side examples:

```yaml
hooks:
  # User-side example: forward the event to your own local endpoint — a
  # service you run yourself. The plugin does not provide or start it.
  # The body carries targetPackage so the phone-side notification lands
  # under that app's identity (icon/name); tapping it opens that app.
  # Endpoint / target app / source tag are environment-configurable with
  # local-machine defaults:
  #   DSH_NOTIFY_URL            (default http://127.0.0.1:18765/send)
  #   DSH_NOTIFY_TARGET_PACKAGE (default com.wintersold1er.dshportal)
  #   DSH_NOTIFY_SOURCE         (default dsh-event-hooks)
  - name: forward-event
    events: [turn-complete, needs-input]
    runtime: shell
    timeoutMs: 5000
    script: |
      curl -sS -m 5 -X POST "${DSH_NOTIFY_URL:-http://127.0.0.1:18765/send}" \
        -H 'Content-Type: application/json' \
        -d "{\"title\":\"DSH ${DSH_EVENT}\",\"content\":\"${DSH_SUMMARY}\",\"targetPackage\":\"${DSH_NOTIFY_TARGET_PACKAGE:-com.wintersold1er.dshportal}\",\"source\":\"dsh-event-hooks\"}"

  # Generic example: pure local work, no network involved.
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
```

## Custom hooks

Each hook runs one child process. The event payload arrives as JSON on stdin,
and the same values are mirrored into environment variables:
`DSH_EVENT`, `DSH_SESSION_ID`, `DSH_SESSION_CWD`, `DSH_TURN`, `DSH_REASON`,
`DSH_SUMMARY`, `DSH_TIME`, and `DSH_PAYLOAD` for small payloads.
`DSH_SUMMARY` carries the event's own one-line data (the error message for
`turn-error`, the question text for `needs-input`, the tool and reason for
`needs-approval`, empty otherwise).

```yaml
hooks:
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
