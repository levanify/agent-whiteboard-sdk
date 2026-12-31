import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { dirname, resolve } from 'node:path'
import { readPeople } from '@agent-access/client'
import { embedOrigins } from '@agent-whiteboard/engine'
import { createWhiteboard, peopleOf } from '@agent-whiteboard/server'
import { getRequestListener } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Effect, Redacted, Result } from 'effect'
import { readSettings } from './settings.ts'

const isDev = process.argv.includes('--dev'),
  root = resolve(import.meta.dirname, '..')
const read = await Effect.runPromise(Effect.result(readSettings()))
if (Result.isFailure(read)) {
  console.error(read.failure.message)
  process.exit(1)
}
const { port, host, origin, local, isShared, database, bucket, env } = read.success

/** On your own computer it starts without any setting. The key is made once, and is beside the boards. */
function localKey(): string | undefined {
  if (isShared || !['127.0.0.1', 'localhost', '::1'].includes(host)) return undefined
  const file = resolve(dirname(local), 'owner-key')
  mkdirSync(dirname(local), { recursive: true })
  if (!existsSync(file)) writeFileSync(file, `${randomBytes(18).toString('base64url')}\n`, { mode: 0o600 })
  return readFileSync(file, 'utf8').trim()
}
const key = localKey(),
  people = readPeople(key === undefined ? env : { ...env, OWNER_KEY: key }, peopleOf(origin))
const { app, close } = await createWhiteboard({
  ...{ origin, people, pool: database.pool, bucket, sqliteFile: database.file },
  database: Redacted.isRedacted(database.url) ? Redacted.value(database.url) : database.url,
})

/** Fonts are shaped with WebAssembly, pictures on a board are data addresses, and links can show live from a few sites. */
const policy = `default-src 'none'; frame-src ${embedOrigins.join(' ')}; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`

async function listener() {
  if (!isDev) {
    app.use('*', async (c, next) => {
      await next()
      if (c.res.headers.get('Content-Type')?.startsWith('text/html') === true) {
        // The pages for signing in have their own.
        if (!c.res.headers.has('Content-Security-Policy')) c.res.headers.set('Content-Security-Policy', policy)
        c.res.headers.set('Cache-Control', 'no-cache')
      }
    })
    app.use('/sw.js', async (c, next) => {
      await next()
      c.res.headers.set('Cache-Control', 'no-cache')
    })
    app.use('/assets/*', async (c, next) => {
      await next()
      if (c.res.ok) c.res.headers.set('Cache-Control', 'public, max-age=31536000, immutable')
    })
    app.get('*', serveStatic({ root: resolve(root, 'dist') }))
    return getRequestListener(app.fetch)
  }
  const api = getRequestListener(app.fetch)
  const { createServer: createVite } = await import('vite')
  const vite = await createVite({
    configFile: resolve(root, 'vite.config.ts'),
    // Otherwise it writes a copy of its settings and deletes it, and `node --watch` starts again each time.
    configLoader: 'native',
    server: { middlewareMode: true, hmr: { port: port + 1 } },
  })
  return (request: IncomingMessage, response: ServerResponse) => {
    const isApi = /^\/(?:api|v1|mcp|fonts|healthz|access|\.well-known)(?:[/?]|$)/.test(request.url ?? '')
    if (isApi) void api(request, response)
    else vite.middlewares(request, response)
  }
}
const server = createServer(await listener())
server.listen(port, host, () => {
  console.log(`Agent Whiteboard is at ${origin}`)
  if (key !== undefined) console.log(`Sign in with this key: ${key}`)
})
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => {
    server.close(() => {
      void close().finally(() => process.exit(0))
    })
    server.closeAllConnections()
  })
