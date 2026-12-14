#!/usr/bin/env node
/**
 * Standalone preview server for the Event Hooks Studio UI.
 *
 * Serves the same ui/ directory and the same PushServer HTTP surface as the
 * plugin, without DSH: plugin default config, port 18766. Used for QA and for
 * sketching the console before the plugin is loaded in a host.
 *
 *   node scripts/serve-ui.mjs [port]
 */

import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PushServer } from '../lib/push-server.js'
import { normalizeConfig } from '../lib/config.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const port = Number(process.argv[2] ?? process.env.PORT ?? 18_766)

const config = normalizeConfig({})

const server = new PushServer({
  host: '127.0.0.1',
  port,
  path: config.push.path,
  uiDir: join(ROOT, 'ui'),
  describe: () => ({
    version: PKG.version,
    notify: { enabled: config.notify.enabled, events: config.notify.events },
    interpreters: config.interpreters,
    hooks: config.hooks.map(hook => ({
      name: hook.name,
      enabled: hook.enabled,
      events: hook.events,
      runtime: hook.runtime,
      ...(hook.file !== '' ? { file: hook.file } : {}),
      ...(hook.script !== '' ? { script: hook.script } : {}),
      timeoutMs: hook.timeoutMs,
    })),
  }),
})

await server.start()
console.log(`event-hooks studio preview: http://127.0.0.1:${server.port}/`)

const shutdown = () => {
  server.stop().then(() => process.exit(0))
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)