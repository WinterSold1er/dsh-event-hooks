# Event hooks

Runs your Python or shell code when a DSH event happens, and pushes a
notification to the phone through the ColorOS notification hook channel.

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

Subagent sessions are skipped unless `includeSubagents: true`.

`turn-aborted` payloads carry a `cancelKind` field (`user`, `parent`, `hook`,
`disposed`, or `legacy`). Note that a DSH host restart cancels active turns
with `hook`/`disposed`, so a subscription to `turn-aborted` should filter on
`cancelKind` itself if it only cares about user-initiated cancellations. The
default `notify.events` list does not include `turn-aborted`, `turn-max-tokens`,
or `turn-blocked`; hooks may subscribe to all seven events.

## Phone push channel

The plugin serves a WebSocket endpoint that the Android module
`io.github.wintersold1er.coloroshook` connects to; every JSON message becomes a
notification. Defaults: `ws://0.0.0.0:18765/ws`, no token.

Configure the phone once in the hook module app:

1. Endpoint URL: `ws://<this-machine-tailscale-ip>:18765/ws`
2. Transport: `AUTO` (the `ws://` scheme selects WebSocket)
3. Delivery mode: `NATIVE_NOTIFY`
4. Save; the module reconnects automatically.

The plugin also exposes an HTTP control surface:

```bash
curl http://127.0.0.1:18765/status
curl -X POST http://127.0.0.1:18765/send \
  -H 'Content-Type: application/json' \
  -d '{"title":"DSH","content":"hello from a script"}'
```

Set `push.token` to require `Authorization: Bearer <token>` on both.

The server binds `0.0.0.0` by default and accepts connections without a token.
For production setups on a shared or public network, set `push.token` and
mirror the same value into the phone module's `authToken`; the plugin logs a
warning at startup when it listens on a non-loopback address without one.

## Studio (web console)

The same push server also serves **Event Hooks Studio**, a paper-styled live
console for the relay: open `http://<host>:<port>/` in a browser. It shows the
connection state (phone ONLINE/OFFLINE, clients, pushes, delivered, uptime),
a seismograph-style trace of every push, the last 50 events with exact
timestamps, the phone endpoint with a test-push form, the configured hook
manifest and the event dictionary. All data comes from the live API; nothing
is faked, and with no phone connected the page reads OFFLINE.

HTTP surface added for the Studio (existing routes unchanged):

| Route | Method | Purpose |
|---|---|---|
| `/`, `/ui/*` | GET | static Studio files from the plugin's `ui/` directory |
| `/api/state` | GET | JSON snapshot: version, uptime, counters, endpoint, notify events, interpreters, hooks, recent pushes |
| `/api/events` | GET | Server-Sent Events stream: one `data:` frame per push plus a 15 s keepalive |
| `/api/test` | POST | `{title, content}` validation + real publish; returns `{ok, delivered, clients, id}` |

`push.token` still guards `POST /send` and `POST /api/test`; the static files
and the read-only endpoints stay open so the console can load, which means a
token-protected server should not be exposed to untrusted networks without a
reverse proxy.

Preview the console without DSH (same defaults, port 18766):

```bash
node scripts/serve-ui.mjs        # http://127.0.0.1:18766/
```

Design record: `DESIGN.md` at the repository root.

## Custom hooks

Each hook runs one child process. The event payload arrives as JSON on stdin,
and the same values are mirrored into environment variables:
`DSH_EVENT`, `DSH_SESSION_ID`, `DSH_SESSION_CWD`, `DSH_TURN`, `DSH_REASON`,
`DSH_TITLE`, `DSH_BODY`, `DSH_TIME`, and `DSH_PAYLOAD` for small payloads.
`DSH_TITLE` and `DSH_BODY` carry the notification title and body that the
phone would receive for the event, so a hook can reuse them verbatim.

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
