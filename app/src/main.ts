/** The server of its own: with the page that was built, or with `--dev` beside the page from its sources. */
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { readPeople } from '@agent-access/client'
import { runProduct, serve } from '@agent-kit/product/effect/node'
import { peopleOf } from '@agent-whiteboard/server'
import { whiteboardApp, whiteboardLayer } from '@agent-whiteboard/server/effect'
import { Console, Context, Effect, Layer, Redacted } from 'effect'
import { pageFiles } from './page-files.ts'
import { readSettings } from './settings.ts'

const isDev = process.argv.includes('--dev'),
  root = resolve(import.meta.dirname, '..')
type Settings = Effect.Success<ReturnType<typeof readSettings>>

/** What the part that listens has to know. */
class Start extends Context.Service<
  Start,
  Pick<Settings, 'port' | 'host' | 'origin'> & {
    /** Only if it was made here. */
    readonly key: string | undefined
  }
>()('whiteboard/Start') {}

/** On your own computer it starts without any setting. The key is made once, and is beside the boards. */
function localKey({ isShared, host, local }: Settings): string | undefined {
  if (isShared || !['127.0.0.1', 'localhost', '::1'].includes(host)) return undefined
  const file = resolve(dirname(local), 'owner-key')
  mkdirSync(dirname(local), { recursive: true })
  if (!existsSync(file)) writeFileSync(file, `${randomBytes(18).toString('base64url')}\n`, { mode: 0o600 })
  return readFileSync(file, 'utf8').trim()
}
/** They close after the server has given its last answer. */
const services = Layer.unwrap(
  Effect.gen(function* () {
    const settings = yield* readSettings(),
      { port, host, origin, database, bucket, env } = settings
    return yield* Effect.sync(() => {
      const key = localKey(settings),
        people = readPeople(key === undefined ? env : { ...env, OWNER_KEY: key }, peopleOf(origin))
      return Layer.merge(
        whiteboardLayer({
          ...{ origin, people, pool: database.pool, bucket, sqliteFile: database.file },
          database: Redacted.isRedacted(database.url) ? Redacted.value(database.url) : database.url,
        }),
        Layer.succeed(Start, { port, host, origin, key }),
      )
    })
  }),
)

/** Vite answers at the address that people open, and hands on what is for the server. */
const beside = Effect.fnUntraced(function* (api: number, { port, host }: Start['Service']) {
  const { createServer } = yield* Effect.promise(() => import('vite'))
  const vite = yield* Effect.acquireRelease(
    Effect.promise(() =>
      createServer({
        configFile: resolve(root, 'vite.config.ts'),
        // Otherwise it writes a copy of its settings and deletes it, and `node --watch` starts again each time.
        configLoader: 'native',
        server: {
          ...{ port, host, strictPort: true },
          proxy: { '^/(?:api|v1|mcp|fonts|healthz|access|\\.well-known)(?:[/?]|$)': `http://127.0.0.1:${api}` },
        },
      }),
    ),
    (made) => Effect.promise(() => made.close()),
  )
  yield* Effect.promise(() => vite.listen())
})
const listening = Effect.gen(function* () {
  const start = yield* Start,
    { port, host, origin, key } = start,
    at = new URL(origin).origin
  if (isDev) yield* beside((yield* serve(whiteboardApp(at), { port: 0, host: '127.0.0.1' })).port, start)
  else yield* serve(whiteboardApp(at, pageFiles(resolve(root, 'dist'))), { port, host })
  yield* Console.log(`Agent Whiteboard is at ${origin}`)
  if (key !== undefined) yield* Console.log(`Sign in with this key: ${key}`)
})
// The last answers get five seconds, and what was begun then still gets saved.
runProduct(listening, services, { longestStop: '16 seconds', logs: 'whole' })
