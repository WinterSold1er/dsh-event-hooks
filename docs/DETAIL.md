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
`cordis.patch.yml` (it ships the row with an empty `hooks:` list), then apply
the change: re-enable the plugin row in the Plugins panel (which recomposes
the profile) or restart DSH. Machine-specific hooks belong in your local
profile layer (`~/.dsh/profiles/<profile>/cordis.patch.yml`), not in this
repository. This is a deliberate trade-off:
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
The repository ships **no active hook** (`hooks:` is an empty list); the
examples below are user-side examples with placeholder values
(`http://127.0.0.1:8080/send`, `com.example.app`) — replace them with your
own. Machine-specific setups belong in your local profile layer
(`~/.dsh/profiles/<profile>/cordis.patch.yml`), not in this repository.

```yaml
hooks:
  # User-side example: forward the event to your own local endpoint — a
  # service you run yourself. The plugin does not provide or start it.
  # Placeholders only: replace the endpoint URL and the package below.
  # Every value is environment-configurable:
  #   DSH_NOTIFY_URL             POST endpoint         (default http://127.0.0.1:8080/send)
  #   DSH_NOTIFY_TARGET_PACKAGE  target package        (default com.example.app)
  #   DSH_NOTIFY_LAUNCH_PACKAGE  tap-opens package     (default: follows targetPackage)
  #   DSH_NOTIFY_CHANNEL_ID      channel id            (default dsh_events)
  #   DSH_NOTIFY_CHANNEL_NAME    channel name          (default DSH events)
  #   DSH_NOTIFY_IMPORTANCE      0..5                  (default: event-dependent)
  #   DSH_NOTIFY_CLICK_URL       tap-opens-URL override (default: unset — see trade-off below)
  #   DSH_NOTIFY_SOURCE          payload source tag    (default dsh-event-hooks)
  - name: forward-event
    events: [turn-complete, needs-input, needs-approval]
    runtime: python
    timeoutMs: 8000
    script: |
      import json, os, re, sys
      import urllib.request

      try:
          event = os.environ.get('DSH_EVENT', '')
          summary = os.environ.get('DSH_SUMMARY', '')
          cwd = os.environ.get('DSH_SESSION_CWD', '')
          turn = os.environ.get('DSH_TURN', '')
          session_id = os.environ.get('DSH_SESSION_ID', '')

          short_names = {
              'turn-complete': 'turn complete',
              'needs-input': 'needs input',
              'needs-approval': 'needs approval',
          }
          title = 'DSH · ' + short_names.get(event, event or 'event')

          content = summary
          if not content:
              content = cwd
              if turn:
                  content = f'{content} · turn {turn}' if content else f'turn {turn}'
              if not content:
                  content = event or 'DSH event'

          # subText is an extensible protocol carrier: a compact JSON string
          # (protocol v=1). Fields: event is always present; session/turn/
          # reason/time/cwd appear only when their DSH_* variable is
          # non-empty (empty values are omitted); turn becomes an int when
          # it is purely ASCII-numeric and stays a string otherwise.
          meta = {'v': 1, 'event': event}
          if session_id:
              meta['session'] = session_id
          if turn:
              meta['turn'] = int(turn) if turn.isascii() and turn.isdigit() else turn
          reason = os.environ.get('DSH_REASON', '')
          if reason:
              meta['reason'] = reason
          event_time = os.environ.get('DSH_TIME', '')
          if event_time:
              meta['time'] = event_time
          if cwd:
              meta['cwd'] = cwd
          sub_text = json.dumps(meta, ensure_ascii=False, separators=(',', ':'))

          url = os.environ.get('DSH_NOTIFY_URL', 'http://127.0.0.1:8080/send')
          target_package = os.environ.get('DSH_NOTIFY_TARGET_PACKAGE', 'com.example.app')
          launch_package = os.environ.get('DSH_NOTIFY_LAUNCH_PACKAGE') or target_package
          channel_id = os.environ.get('DSH_NOTIFY_CHANNEL_ID', 'dsh_events')
          channel_name = os.environ.get('DSH_NOTIFY_CHANNEL_NAME', 'DSH events')
          source = os.environ.get('DSH_NOTIFY_SOURCE', 'dsh-event-hooks')

          default_importance = 3 if event == 'turn-complete' else 4
          try:
              importance = int(os.environ.get('DSH_NOTIFY_IMPORTANCE', ''))
              if not 0 <= importance <= 5:
                  importance = default_importance
          except ValueError:
              importance = default_importance

          body = {
              'title': title,
              'content': content,
              'targetPackage': target_package,
              'launchPackage': launch_package,
              'channelId': channel_id,
              'channelName': channel_name,
              'importance': importance,
              'source': source,
          }
          # subText is always sent (at least v/event).
          body['subText'] = sub_text
          click_url = os.environ.get('DSH_NOTIFY_CLICK_URL', '')
          if click_url:
              body['clickUrl'] = click_url

          request = urllib.request.Request(
              url,
              data=json.dumps(body).encode('utf-8'),
              headers={'Content-Type': 'application/json'},
              method='POST',
          )
          with urllib.request.urlopen(request, timeout=3) as response:
              # Capped read: the response body is the endpoint's small JSON;
              # the cap keeps a configurable endpoint from pumping unbounded
              # data into hook memory.
              response.read(1024)
      except Exception as error:
          # A failing hook must never affect DSH: keep exit 0, but leave one
          # short reason on stderr (the plugin panel's recent-runs list shows
          # it) with any URL credentials scrubbed out of the line.
          reason = f'{type(error).__name__}: {error}'
          reason = re.sub(r'//[^/@\s]+@', '//', reason)
          reason = re.sub(r'\?\S*', '', reason)
          sys.stderr.write('forward-event: ' + reason[:160] + '\n')
      sys.exit(0)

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

### Payload field contract

The forwarding example above POSTs this JSON body. The field names below are
what a typical phone-side push endpoint (e.g. a notification-dispatch
service) understands; your own endpoint decides which fields it reads.

| Field | Meaning | Behavior when omitted |
| --- | --- | --- |
| `title` | Notification title (aliases: `subject`, `header`) | Falls back to `topic`, then to the module's plain-text default title |
| `content` | Notification body (aliases: `message`, `body`, `text`, `msg`) | Sent as-is; a payload with neither title nor content is ignored |
| `subText` | Free-form string (aliases: `sub_text`, `subtitle`, `topic`). The example hook puts a **compact JSON protocol object** (v=1) in it so the subtitle can carry structured metadata instead of a fixed text line — see the `subText` protocol below | Omitted entirely — the module only renders a subtitle when provided (the example always sends it) |
| `targetPackage` | App package the notification belongs to (aliases incl. `app`, `package`, `pkg`); decides which app's icon/name it shows under | Falls back to the endpoint's configured default package, then to none |
| `launchPackage` | Package opened when the notification is tapped (alias `launch_package`) | Defaults to `targetPackage` |
| `channelId` / `channelName` | Notification channel (aliases `channel_id` / `channel_name`); created under the target package with the given id/name/importance when it does not exist yet | Module defaults (`coloros_hook_push` / `Custom Endpoint Push`) |
| `importance` | Channel importance 0..5 (the module ultimately clamps to 1..4: `NotificationManager.IMPORTANCE_MIN..IMPORTANCE_HIGH`) | 4 |
| `clickUrl` | When present, tapping opens this URL (`ACTION_VIEW`) — **trade-off: it overrides "tap opens the app"** and jumps to the browser/app that can handle the scheme | Unset — tapping launches `launchPackage ?: targetPackage` |
| `source` | Free-form sender tag | Not read by the phone module; only shown by the studio UI |

The example script serialises `subText` with
`json.dumps(meta, ensure_ascii=False, separators=(',', ':'))` — compact JSON,
no spaces. Protocol fields:

| Field | Source | Rule |
| --- | --- | --- |
| `v` | — | Protocol version, always the integer `1` |
| `event` | `DSH_EVENT` | Always present (the event that fired) |
| `session` | `DSH_SESSION_ID` | Raw session id; omitted when empty |
| `turn` | `DSH_TURN` | Integer when purely ASCII-numeric, otherwise the raw string; omitted when empty |
| `reason` | `DSH_REASON` | Omitted when empty |
| `time` | `DSH_TIME` | Omitted when empty |
| `cwd` | `DSH_SESSION_CWD` | Omitted when empty |

Empty-valued fields are **omitted entirely**: a receiver decides whether a
field was provided by the presence of its key — this protocol never sends
empty-string values. The object is extensible: future protocol fields bump
`v` or add keys without breaking receivers that only read the keys they
know.

The example script sets `clickUrl` only when `DSH_NOTIFY_CLICK_URL` is
non-empty, so the default tap behavior stays "open the app".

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
