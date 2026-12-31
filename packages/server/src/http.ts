import { readFile } from 'node:fs/promises'
import { AccessError, answerSharing, type People, traceOf } from '@agent-access/client'
import {
  among,
  boardFileLimit,
  fontFiles,
  isRefusal,
  isUpTo,
  madeFirst,
  mustBe,
  NotReadable,
  problemsOf,
  type Refusal,
  rareFontFiles,
  refuse,
  roles,
  SentChange,
  SentUndo,
  trimmed,
} from '@agent-whiteboard/engine'
import { Schema } from 'effect'
import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { secureHeaders } from 'hono/secure-headers'
import { streamSSE } from 'hono/streaming'
import { apiFor, describeApi } from './api.ts'
import type { Boards } from './boards.ts'
import type { Crowd } from './crowd.ts'
import { addFileRoutes } from './file-routes.ts'
import { Line } from './line.ts'
import type { Rooms } from './live.ts'
import type { Looks } from './looks.ts'
import { handleMcp } from './mcp.ts'
import type { Meetings } from './meetings.ts'
import { notThere } from './open-boards.ts'
import { fontAt } from './picture.ts'
import type { Previews } from './previews.ts'
import { statusOf } from './refusals.ts'
import { type Actor, agentIn, agentOf, personOf } from './rules/people.ts'
import type { SeenComments } from './seen-comments.ts'
import type { Shelf } from './shelf.ts'
import type { SavedTemplates } from './templates.ts'
import { hereFor, togetherFor } from './together.ts'
import type { UploadShelf } from './uploads.ts'
import type { Versions } from './versions.ts'

export interface Parts {
  readonly people: People
  readonly crowd: Crowd
  readonly boards: Boards
  readonly rooms: Rooms
  readonly meetings: Meetings
  readonly uploads: UploadShelf
  readonly looks: Looks
  readonly templates: SavedTemplates
  readonly shelf: Shelf
  readonly seenComments: SeenComments
  readonly previews: Previews
  readonly versions: Versions
  /** The address people open, such as https://whiteboard.example.com. */
  readonly origin: string
}
export type Env = { Variables: { actor: Actor } }

const name = trimmed.check(Schema.isMinCodePoints(1), isUpTo(120)),
  title = trimmed.check(Schema.isMinCodePoints(1), isUpTo(200)),
  organization = Schema.optional(Schema.String.check(isUpTo(100)))
const revision = madeFirst(Number, Schema.Finite).check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0))
const fromFrames = Schema.Struct({
  board: Schema.String,
  frames: Schema.Array(Schema.String).check(Schema.isMinLength(1), Schema.isMaxLength(1_000)),
  title,
})
const newBoard = Schema.Struct({ title, organization }),
  titled = Schema.Struct({ title }),
  copied = Schema.Struct({ title, revision: Schema.optional(revision) }),
  filed = among({ starred: Schema.optional(Schema.Boolean), folder: Schema.optional(Schema.NullOr(Schema.String)) }),
  seen = Schema.Struct({ ids: Schema.Array(Schema.String.check(isUpTo(200))).check(Schema.isMaxLength(20_000)) }),
  nameOfFolder = Schema.Struct({ name }),
  nameOfVersion = Schema.Struct({ name: trimmed.check(isUpTo(120)) }),
  restored = Schema.Struct({ revision, changeId: Schema.String.check(Schema.isMinCodePoints(8), isUpTo(100)) })
/** Whoever is asked for by a request that only an agent sends. */
const isForAgents = (path: string) => path === '/mcp' || path.startsWith('/v1/')

export function createApp(parts: Parts): Hono<Env> {
  const { people, crowd, boards, rooms, templates, shelf, seenComments, previews, versions, origin } = parts
  const app = new Hono<Env>()
  const secure = origin.startsWith('https:')
  /** Never a promise, which would be answered as an empty object. */
  const answer = (c: Context, result: Readonly<Record<string, unknown>> | undefined | Refusal) =>
    isRefusal(result)
      ? c.json({ refused: result.refused, message: result.message }, statusOf(result))
      : c.json(result ?? {})
  async function body<T extends Schema.ConstraintDecoder<unknown>>(c: Context, shape: T): Promise<T['Type']> {
    return mustBe(shape, await c.req.json())
  }
  const id = (c: Context<Env>) => c.req.param('id') ?? ''

  app.onError((error, c) => {
    if (error instanceof NotReadable)
      return c.json({ refused: 'invalid', message: problemsOf(error.unread)[0]?.message ?? 'Check what you sent' }, 400)
    if (error instanceof SyntaxError) return c.json({ refused: 'invalid', message: 'Send JSON' }, 400)
    if (error instanceof AccessError) return c.json({ refused: error.code, message: error.message }, error.status)
    console.error(`${c.req.method} ${new URL(c.req.url).pathname} failed:`, error)
    return c.json({ refused: 'broken', message: 'Something went wrong here. Try again' }, 500)
  })
  app.use(
    secureHeaders({
      xFrameOptions: 'DENY',
      referrerPolicy: 'same-origin',
      strictTransportSecurity: secure,
    }),
  )
  const atMost = (maxSize: number) =>
    bodyLimit({ maxSize, onError: (c) => c.json({ refused: 'too_large', message: 'Send less at a time' }, 413) })
  const usual = atMost(12 * 1024 * 1024),
    boardFile = atMost(boardFileLimit)
  // From somebody whom we do not know, only a form for signing in is read at all.
  const short = atMost(64 * 1024)
  app.get('/healthz', (c) => c.text('ok'))
  app.get('/v1/openapi.json', (c) => c.json(describeApi(origin)))
  // Pages for signing in and out, and what tells agents how to.
  app.use('/access/*', short)
  app.use(async (c, next) => {
    const session = c.req.header('Cookie') ?? '',
      reply = await people.handle(c.req.raw)
    if (reply === null) return next()
    if (reply.status === 303 && c.req.path === '/access/signout') rooms.signedOut(session)
    return reply
  })
  app.use('/mcp', async (c, next) => {
    const from = c.req.header('Origin')
    if (from !== undefined && from !== origin)
      return c.json({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Origin not allowed' } }, 403)
    return next()
  })
  app.use('/v1/*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    return next()
  })
  // A page on another site can make a browser send the cookie. It cannot make it send our Origin.
  app.use('/api/*', async (c, next) => {
    if (c.req.method !== 'GET' && c.req.header('Origin') !== origin)
      return c.json({ refused: 'not_allowed', message: `Open the whiteboard at ${origin}` }, 403)
    c.header('Cache-Control', 'no-store')
    return next()
  })
  /** Who asks, or what to tell them. */
  async function whoAsks(c: Context): Promise<Actor | Response> {
    if (!isForAgents(c.req.path)) {
      const identity = await people.who(c.req.raw)
      // A page that is still open for one person does not act for the next one who signs in to the same browser.
      return identity === null || (c.req.query('as') ?? identity.person.id) !== identity.person.id
        ? c.json({ refused: 'signed_out', message: 'Sign in first' }, 401)
        : personOf(identity)
    }
    const agent = await people.agent(c.req.raw)
    if (agent instanceof Response) {
      if (c.req.path === '/mcp') return agent
      const message = 'Say which agent this is: Authorization: Bearer ...'
      return c.json({ refused: 'signed_out', message }, 401, {
        'WWW-Authenticate': agent.headers.get('WWW-Authenticate') ?? 'Bearer',
      })
    }
    return agent.scopes.includes('read')
      ? agentOf(agent, traceOf(c.req.raw))
      : c.json({ refused: 'not_allowed', message: 'This agent may not read boards. Connect it again and let it' }, 403)
  }
  app.use(async (c, next) => {
    if (!isForAgents(c.req.path) && !c.req.path.startsWith('/api/')) return next()
    if (c.req.path === '/api/me') return next()
    const actor = await whoAsks(c)
    if (actor instanceof Response) return actor
    c.set('actor', actor)
    if (c.req.method === 'GET' || c.req.method === 'HEAD') return next()
    return (c.req.path === '/api/board-files' ? boardFile : usual)(c, async () => {
      if (isForAgents(c.req.path)) return next()
      // It may have taken a while to arrive, and its person may have signed out since.
      const body = await c.req.raw.arrayBuffer()
      // An empty body is a body too. Without one, Node's server does not let a request that was read be made again.
      c.req.raw = new Request(c.req.raw, { body })
      const still = await whoAsks(c)
      if (still instanceof Response) c.res = still
      else {
        c.set('actor', still)
        await next()
      }
    })
  })
  app.all('/mcp', (c) => handleMcp(parts, c.req.raw, agentIn(c.get('actor'))))
  app.route('/v1', apiFor(parts))
  app.get('/fonts/:file', async (c) => {
    const file = c.req.param('file')
    if (![...fontFiles, ...rareFontFiles].some((font) => font.file === file)) return c.notFound()
    return c.body(new Uint8Array(await readFile(fontAt(file))), 200, {
      'Content-Type': file.endsWith('.otf') ? 'font/otf' : 'font/ttf',
      'Cache-Control': 'public, max-age=31536000, immutable',
    })
  })

  app.get('/api/me', async (c) => {
    const identity = await people.who(c.req.raw)
    if (identity === null) return c.json({ person: null })
    const { person } = personOf(identity),
      organizations = identity.organizations.map(({ id, name }) => ({ id, name }))
    return c.json({ person, organizations, isAlone: people.kind === 'me' })
  })
  app.get('/api/connecting', async (c) => c.json(await people.connecting(c.get('actor').identity)))

  app.route('/api/boards/:id', hereFor(parts))
  // Whom one can mention is known elsewhere, and what follows cannot wait for it.
  app.use('/api/boards/:id/*', async (c, next) => {
    await crowd.load(c.req.param('id'))
    return next()
  })

  app.get('/api/templates', async (c) => c.json({ templates: await templates.list(c.get('actor')) }))
  app.get('/api/templates/:id', async (c) => {
    const content = await templates.content(c.get('actor'), id(c))
    return answer(c, isRefusal(content) ? content : { ...content })
  })
  app.post('/api/templates', async (c) => {
    const asked = await body(c, fromFrames)
    const kept = await templates.save(c.get('actor'), asked.board, asked.frames, asked.title)
    return answer(c, isRefusal(kept) ? kept : { id: kept })
  })
  app.delete('/api/templates/:id', async (c) => answer(c, await templates.delete(c.get('actor'), id(c))))

  app.get('/api/boards', async (c) => {
    const actor = c.get('actor')
    return c.json({
      boards: await boards.list(actor),
      deleted: await boards.deleted(actor),
      folders: await shelf.folders(actor),
    })
  })
  app.post('/api/boards', async (c) => {
    const asked = await body(c, newBoard)
    const made = await boards.create(c.get('actor'), asked.title, { organization: asked.organization })
    return answer(c, isRefusal(made) ? made : { id: made })
  })
  app.get('/api/boards/:id', async (c) => {
    const about = await boards.about(id(c)),
      role = boards.roleIn(about, c.get('actor'), id(c))
    if (isRefusal(role)) return answer(c, role)
    const { revision, snapshot } = await boards.read(id(c))
    return c.json({ title: about?.title, role, revision, snapshot: new TextDecoder().decode(snapshot()) })
  })
  app.patch('/api/boards/:id', async (c) =>
    answer(c, await boards.rename(c.get('actor'), id(c), (await body(c, titled)).title)),
  )
  app.delete('/api/boards/:id', async (c) => answer(c, await boards.delete(c.get('actor'), id(c))))
  app.post('/api/boards/:id/bring-back', async (c) => answer(c, await boards.bringBack(c.get('actor'), id(c))))
  app.post('/api/boards/:id/duplicate', async (c) => {
    const asked = await body(c, copied)
    const made = await boards.duplicate(c.get('actor'), id(c), asked.title, asked.revision)
    return answer(c, isRefusal(made) ? made : { id: made })
  })
  app.delete('/api/trash/:id', async (c) => answer(c, await boards.deleteForever(c.get('actor'), id(c))))
  app.get('/api/boards/:id/preview.svg', async (c) => {
    const about = await boards.about(id(c)),
      role = boards.roleIn(about, c.get('actor'), id(c))
    if (isRefusal(role)) return answer(c, role)
    return c.body(await previews.preview(id(c), about?.revision ?? 0), 200, {
      'Content-Type': 'image/svg+xml',
      'Content-Security-Policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'",
    })
  })
  app.get('/api/search', async (c) =>
    c.json({ found: await previews.search(c.get('actor'), c.req.query('text') ?? '') }),
  )
  app.put('/api/boards/:id/filed', async (c) => {
    const asked = await body(c, filed)
    return answer(c, await shelf.file(c.get('actor'), id(c), asked))
  })
  app.get('/api/boards/:id/seen-comments', async (c) => answer(c, await seenComments.mark(c.get('actor'), id(c))))
  app.put('/api/boards/:id/seen-comments', async (c) => {
    const { ids } = await body(c, seen)
    return answer(c, await seenComments.mark(c.get('actor'), id(c), ids))
  })
  app.post('/api/folders', async (c) =>
    answer(c, await shelf.addFolder(c.get('actor'), (await body(c, nameOfFolder)).name)),
  )
  app.patch('/api/folders/:id', async (c) =>
    answer(c, await shelf.renameFolder(c.get('actor'), id(c), (await body(c, nameOfFolder)).name)),
  )
  app.delete('/api/folders/:id', async (c) => answer(c, await shelf.removeFolder(c.get('actor'), id(c))))

  /** For `<agent-share>`. */
  app.on(['GET', 'POST', 'DELETE'], '/api/boards/:id/sharing', async (c) => {
    const sorry = (why: Refusal) => c.json({ error: { code: why.refused, message: why.message } }, statusOf(why))
    const { identity } = c.get('actor'),
      about = await boards.about(id(c)),
      role = boards.roleIn(about, c.get('actor'), id(c))
    if (isRefusal(role) || about === undefined) return sorry(isRefusal(role) ? role : notThere())
    const { title, organization } = about
    if (organization === null)
      return sorry(refuse('not_allowed', 'This board belongs to nobody but you. Copy it into an organization to share'))
    return answerSharing(people, c.req.raw, identity, {
      ...{ name: title, url: `${origin}/#${id(c)}`, organization, publicly: false },
      roles: role === 'owner' ? roles : [],
      list: async () => [...(await crowd.shares(id(c)))],
      put: (share, check) => boards.share(id(c), share, check),
      remove: (principal, check) => boards.unshare(id(c), principal, check),
    })
  })

  app.post('/api/boards/:id/changes', async (c) => {
    const change = await boards.change(c.get('actor'), id(c), await body(c, SentChange))
    return answer(c, isRefusal(change) ? change : { change })
  })
  app.post('/api/boards/:id/undo', async (c) => {
    const change = await boards.undo(c.get('actor'), id(c), await body(c, SentUndo))
    return answer(c, isRefusal(change) ? change : { change })
  })
  app.get('/api/boards/:id/history', async (c) => {
    const role = await boards.access(c.get('actor'), id(c)),
      { before, by, byName } = c.req.query()
    if (isRefusal(role)) return answer(c, role)
    const author = by === undefined || byName === undefined ? undefined : { by, byName }
    return c.json({
      changes: await boards.history(id(c), {
        before: before === undefined ? undefined : mustBe(revision, before),
        author,
      }),
    })
  })
  app.get('/api/boards/:id/versions', async (c) => {
    const role = await boards.access(c.get('actor'), id(c))
    if (isRefusal(role)) return answer(c, role)
    return c.json({ versions: await versions.list(id(c)), authors: await versions.authors(id(c)) })
  })
  app.get('/api/boards/:id/versions/:revision', async (c) => {
    const role = await boards.access(c.get('actor'), id(c))
    if (isRefusal(role)) return answer(c, role)
    const old = await boards.at(id(c), mustBe(revision, c.req.param('revision')))
    return answer(c, isRefusal(old) ? old : { snapshot: new TextDecoder().decode(old.save()) })
  })
  app.put('/api/boards/:id/versions/:revision', async (c) => {
    const asked = await body(c, nameOfVersion)
    return answer(c, await versions.name(c.get('actor'), id(c), mustBe(revision, c.req.param('revision')), asked.name))
  })
  app.post('/api/boards/:id/restore', async (c) => {
    const asked = await body(c, restored)
    const change = await boards.restore(c.get('actor'), id(c), asked)
    return answer(c, isRefusal(change) ? change : { change })
  })
  addFileRoutes(app, parts)
  app.route('/api/boards/:id', togetherFor(parts))
  app.get('/api/boards/:id/live', (c) => {
    const board = id(c),
      actor = c.get('actor')
    // A browser that connects again says which change it had last.
    const after = mustBe(revision, c.req.header('Last-Event-ID') ?? c.req.query('after') ?? 0)
    c.header('X-Accel-Buffering', 'no')
    return streamSSE(c, async (stream) => {
      const line = new Line(after, (revision) => boards.changeAfter(board, revision))
      const now = async () => {
        const identity = await people.who(c.req.raw)
        return identity === null ? undefined : personOf(identity)
      }
      stream.onAbort(() => line.end())
      const seat = await rooms.join({ session: c.req.header('Cookie') ?? '', now }, actor, board, (event) =>
        line.put(event),
      )
      try {
        while (!stream.aborted && !stream.closed) {
          const event = await line.next(20_000)
          if (event === undefined) {
            if (!stream.aborted) await stream.write(': still here\n\n')
            continue
          }
          await stream.writeSSE({
            data: JSON.stringify(event),
            ...(event.kind === 'changed' ? { id: String(event.change.revision) } : {}),
          })
          if (event.kind === 'closed') break
        }
      } finally {
        seat.leave()
      }
    })
  })
  app.all('/api/*', (c) => c.json({ refused: 'not_there', message: 'There is nothing at this address' }, 404))
  return app
}
