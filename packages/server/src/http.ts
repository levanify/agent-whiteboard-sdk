import { readFile } from 'node:fs/promises'
import {
  boardFileLimit,
  fontFiles,
  isRefusal,
  type Refusal,
  rareFontFiles,
  roles,
  SentChange,
  SentUndo,
} from '@agent-whiteboard/engine'
import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { secureHeaders } from 'hono/secure-headers'
import { streamSSE } from 'hono/streaming'
import { z } from 'zod'
import { apiFor } from './api.ts'
import type { Boards } from './boards.ts'
import { addFileRoutes } from './file-routes.ts'
import { Line } from './line.ts'
import type { Rooms } from './live.ts'
import type { Looks } from './looks.ts'
import { handleMcp } from './mcp.ts'
import type { Meetings } from './meetings.ts'
import type { Actor, People } from './people.ts'
import { fontAt } from './picture.ts'
import type { Previews } from './previews.ts'
import { statusOf } from './refusals.ts'
import type { SeenComments } from './seen-comments.ts'
import type { Shelf } from './shelf.ts'
import type { SavedTemplates } from './templates.ts'
import { togetherFor } from './together.ts'
import type { UploadShelf } from './uploads.ts'
import type { Versions } from './versions.ts'

export interface Parts {
  readonly people: People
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

const cookie = 'agent_whiteboard'
const name = z.string().trim().min(1).max(120),
  title = z.string().trim().min(1).max(200),
  email = z.email().max(200),
  password = z.string().min(10, 'Use a password of at least 10 characters').max(200)
const revision = z.coerce.number().int().nonnegative()

export function createApp(parts: Parts): Hono<Env> {
  const { people, boards, rooms, templates, shelf, seenComments, previews, versions, origin } = parts
  const app = new Hono<Env>()
  const secure = origin.startsWith('https:')
  const answer = (c: Context, result: object | undefined | Refusal) =>
    isRefusal(result)
      ? c.json({ refused: result.refused, message: result.message }, statusOf(result))
      : c.json(result ?? {})
  const start = (c: Context, token: string | Refusal) => {
    if (isRefusal(token)) return answer(c, token)
    setCookie(c, cookie, token, { httpOnly: true, sameSite: 'Lax', secure, path: '/', maxAge: 30 * 24 * 60 * 60 })
    return c.json({})
  }
  async function body<T extends z.ZodType>(c: Context, shape: T): Promise<z.output<T>> {
    return shape.parse(await c.req.json())
  }
  const id = (c: Context<Env>) => c.req.param('id') ?? ''

  app.onError((error, c) => {
    if (error instanceof z.ZodError)
      return c.json({ refused: 'invalid', message: error.issues[0]?.message ?? 'Check what you sent' }, 400)
    if (error instanceof SyntaxError) return c.json({ refused: 'invalid', message: 'Send JSON' }, 400)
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
  // Before we know who sends something, it waits in memory, so from others it has to be short.
  const fromOthers = bodyLimit({
    maxSize: 64 * 1024,
    onError: (c) => c.json({ refused: 'signed_out', message: 'Sign in first' }, 401),
  })
  const isKnown = (c: Context) => {
    const key = /^Bearer (.+)$/.exec(c.req.header('Authorization') ?? '')?.[1]
    return (key === undefined ? people.bySession(getCookie(c, cookie) ?? '') : people.byKey(key)) !== undefined
  }
  app.use((c, next) => {
    if (c.req.method === 'GET') return next()
    return (!isKnown(c) ? fromOthers : c.req.path === '/api/board-files' ? boardFile : usual)(c, next)
  })
  app.get('/healthz', (c) => c.text('ok'))
  app.all('/mcp', (c) => handleMcp(parts, c.req.raw))
  app.use('/v1/*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    return next()
  })
  app.route('/v1', apiFor(parts))
  app.get('/fonts/:file', async (c) => {
    const file = c.req.param('file')
    if (![...fontFiles, ...rareFontFiles].some((font) => font.file === file)) return c.notFound()
    return c.body(new Uint8Array(await readFile(fontAt(file))), 200, {
      'Content-Type': file.endsWith('.otf') ? 'font/otf' : 'font/ttf',
      'Cache-Control': 'public, max-age=31536000, immutable',
    })
  })

  // A page on another site can make a browser send the cookie. It cannot make it send our Origin.
  app.use('/api/*', async (c, next) => {
    if (c.req.method !== 'GET' && c.req.header('Origin') !== origin)
      return c.json({ refused: 'not_allowed', message: `Open the whiteboard at ${origin}` }, 403)
    c.header('Cache-Control', 'no-store')
    return next()
  })
  app.get('/api/me', (c) => {
    const actor = people.bySession(getCookie(c, cookie) ?? '')
    return c.json({ person: actor?.person ?? null, isNew: people.isEmpty })
  })
  app.post('/api/sign-up', async (c) => {
    const asked = await body(c, z.object({ name, email, password, invite: z.string().optional() }))
    return start(c, await people.signUp(asked.name, asked.email, asked.password, asked.invite))
  })
  app.post('/api/sign-in', async (c) => {
    const asked = await body(c, z.object({ email, password: z.string().max(200) }))
    return start(c, await people.signIn(asked.email, asked.password))
  })

  app.use('/api/*', async (c, next) => {
    const who = () => people.bySession(getCookie(c, cookie) ?? '')
    // What is sent can take its time to arrive, and the session may have ended when it has.
    if (who() !== undefined && c.req.method !== 'GET') await c.req.text()
    const actor = who()
    // A page that is still open for one person does not act for the next one who signs in to the same browser.
    if (actor === undefined || (c.req.query('as') ?? actor.person.id) !== actor.person.id)
      return c.json({ refused: 'signed_out', message: 'Sign in first' }, 401)
    c.set('actor', actor)
    return next()
  })
  app.post('/api/sign-out', (c) => {
    people.signOut(getCookie(c, cookie) ?? '')
    rooms.sweep()
    deleteCookie(c, cookie, { path: '/', secure })
    return c.json({})
  })
  app.post('/api/invites/accept', async (c) => {
    const { invite } = await body(c, z.object({ invite: z.string() }))
    const board = people.accept(c.get('actor').person, invite)
    return answer(c, isRefusal(board) ? board : { board })
  })

  app.get('/api/keys', (c) => c.json({ keys: people.keys(c.get('actor').person.id) }))
  app.post('/api/keys', async (c) => {
    const asked = await body(c, z.object({ name, edits: z.boolean() }))
    return c.json({ key: people.addKey(c.get('actor').person.id, asked.name, asked.edits) })
  })
  app.delete('/api/keys/:id', (c) => {
    people.removeKey(c.get('actor').person.id, c.req.param('id'))
    return c.json({})
  })

  app.get('/api/templates', (c) => c.json({ templates: templates.list(c.get('actor')) }))
  app.get('/api/templates/:id', (c) => answer(c, templates.content(c.get('actor'), id(c))))
  app.post('/api/templates', async (c) => {
    const frames = z.array(z.string()).min(1).max(1_000)
    const asked = await body(c, z.object({ board: z.string(), frames, title }))
    const kept = templates.save(c.get('actor'), asked.board, asked.frames, asked.title)
    return answer(c, isRefusal(kept) ? kept : { id: kept })
  })
  app.delete('/api/templates/:id', (c) => answer(c, templates.delete(c.get('actor'), id(c))))

  app.get('/api/boards', (c) => {
    const actor = c.get('actor')
    return c.json({ boards: boards.list(actor), deleted: boards.deleted(actor), folders: shelf.folders(actor) })
  })
  app.post('/api/boards', async (c) => {
    const made = boards.create(c.get('actor'), (await body(c, z.object({ title }))).title)
    return answer(c, isRefusal(made) ? made : { id: made })
  })
  app.get('/api/boards/:id', (c) => {
    const role = boards.access(c.get('actor'), id(c))
    if (isRefusal(role)) return answer(c, role)
    const { revision, snapshot } = boards.read(id(c))
    return c.json({ title: boards.title(id(c)), role, revision, snapshot: new TextDecoder().decode(snapshot()) })
  })
  app.patch('/api/boards/:id', async (c) =>
    answer(c, boards.rename(c.get('actor'), id(c), (await body(c, z.object({ title }))).title)),
  )
  app.delete('/api/boards/:id', (c) => answer(c, boards.delete(c.get('actor'), id(c))))
  app.post('/api/boards/:id/bring-back', (c) => answer(c, boards.bringBack(c.get('actor'), id(c))))
  app.post('/api/boards/:id/duplicate', async (c) => {
    const asked = await body(c, z.object({ title, revision: revision.optional() }))
    const made = boards.duplicate(c.get('actor'), id(c), asked.title, asked.revision)
    return answer(c, isRefusal(made) ? made : { id: made })
  })
  app.delete('/api/trash/:id', (c) => answer(c, boards.deleteForever(c.get('actor'), id(c))))
  app.get('/api/boards/:id/preview.svg', (c) => {
    const role = boards.access(c.get('actor'), id(c))
    if (isRefusal(role)) return answer(c, role)
    return c.body(previews.preview(id(c)), 200, {
      'Content-Type': 'image/svg+xml',
      'Content-Security-Policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'",
    })
  })
  app.get('/api/search', async (c) =>
    c.json({ found: await previews.search(c.get('actor'), c.req.query('text') ?? '') }),
  )
  app.put('/api/boards/:id/filed', async (c) => {
    const asked = await body(c, z.object({ starred: z.boolean().optional(), folder: z.string().nullable().optional() }))
    return answer(c, shelf.file(c.get('actor'), id(c), asked))
  })
  app.get('/api/boards/:id/seen-comments', (c) => answer(c, seenComments.mark(c.get('actor'), id(c))))
  app.put('/api/boards/:id/seen-comments', async (c) => {
    const { ids } = await body(c, z.object({ ids: z.array(z.string().max(200)).max(20_000) }))
    return answer(c, seenComments.mark(c.get('actor'), id(c), ids))
  })
  app.post('/api/folders', async (c) =>
    answer(c, shelf.addFolder(c.get('actor'), (await body(c, z.object({ name }))).name)),
  )
  app.patch('/api/folders/:id', async (c) =>
    answer(c, shelf.renameFolder(c.get('actor'), id(c), (await body(c, z.object({ name }))).name)),
  )
  app.delete('/api/folders/:id', (c) => answer(c, shelf.removeFolder(c.get('actor'), id(c))))

  app.get('/api/boards/:id/members', (c) => {
    const role = boards.access(c.get('actor'), id(c))
    if (isRefusal(role)) return answer(c, role)
    return answer(c, {
      members: boards.members(id(c)),
      ...(role === 'owner' ? { invites: people.invites(id(c)) } : {}),
    })
  })
  app.post('/api/boards/:id/members', async (c) => {
    const asked = await body(c, z.object({ email, role: z.enum(roles) }))
    const may = boards.access(c.get('actor'), id(c), 'owner')
    if (isRefusal(may)) return answer(c, may)
    const person = people.byEmail(asked.email)
    if (person === undefined)
      return c.json({ invite: `${origin}/?invite=${people.invite(asked.email, id(c), asked.role)}` })
    return answer(c, boards.setMember(c.get('actor'), id(c), person.id, asked.role))
  })
  app.delete('/api/boards/:id/members/:person', (c) =>
    answer(c, boards.setMember(c.get('actor'), id(c), c.req.param('person'), undefined)),
  )

  app.delete('/api/boards/:id/invites', async (c) => {
    const asked = await body(c, z.object({ email })),
      may = boards.access(c.get('actor'), id(c), 'owner')
    if (isRefusal(may)) return answer(c, may)
    people.takeInviteBack(asked.email, id(c))
    return answer(c, undefined)
  })

  app.post('/api/boards/:id/changes', async (c) => {
    const change = boards.change(c.get('actor'), id(c), await body(c, SentChange))
    return answer(c, isRefusal(change) ? change : { change })
  })
  app.post('/api/boards/:id/undo', async (c) => {
    const change = boards.undo(c.get('actor'), id(c), await body(c, SentUndo))
    return answer(c, isRefusal(change) ? change : { change })
  })
  app.get('/api/boards/:id/history', (c) => {
    const role = boards.access(c.get('actor'), id(c)),
      { before, by, byName } = c.req.query()
    if (isRefusal(role)) return answer(c, role)
    const author = by === undefined || byName === undefined ? undefined : { by, byName }
    return c.json({
      changes: boards.history(id(c), { before: before === undefined ? undefined : revision.parse(before), author }),
    })
  })
  app.get('/api/boards/:id/versions', (c) => {
    const role = boards.access(c.get('actor'), id(c))
    if (isRefusal(role)) return answer(c, role)
    return c.json({ versions: versions.list(id(c)), authors: versions.authors(id(c)) })
  })
  app.get('/api/boards/:id/versions/:revision', (c) => {
    const role = boards.access(c.get('actor'), id(c))
    if (isRefusal(role)) return answer(c, role)
    const old = boards.at(id(c), revision.parse(c.req.param('revision')))
    return answer(c, isRefusal(old) ? old : { snapshot: new TextDecoder().decode(old.save()) })
  })
  app.put('/api/boards/:id/versions/:revision', async (c) => {
    const asked = await body(c, z.object({ name: z.string().trim().max(120) }))
    return answer(c, versions.name(c.get('actor'), id(c), revision.parse(c.req.param('revision')), asked.name))
  })
  app.post('/api/boards/:id/restore', async (c) => {
    const asked = await body(c, z.object({ revision, changeId: z.string().min(8).max(100) }))
    const change = boards.restore(c.get('actor'), id(c), asked)
    return answer(c, isRefusal(change) ? change : { change })
  })
  addFileRoutes(app, parts)
  app.route('/api/boards/:id', togetherFor(parts))
  app.get('/api/boards/:id/live', (c) => {
    const board = id(c),
      token = getCookie(c, cookie) ?? ''
    // A browser that connects again says which change it had last.
    const after = revision.parse(c.req.header('Last-Event-ID') ?? c.req.query('after') ?? 0)
    c.header('X-Accel-Buffering', 'no')
    return streamSSE(c, async (stream) => {
      const line = new Line(after, (revision) => boards.changeAfter(board, revision))
      let wake = (): void => undefined
      const who = () => people.bySession(token)
      const seat = rooms.join(who, board, (event) => {
        line.put(event)
        wake()
      })
      stream.onAbort(() => {
        seat.leave()
        wake()
      })
      try {
        while (!stream.aborted && !stream.closed) {
          const event = line.next()
          if (event === undefined) {
            const isQuiet = await new Promise<boolean>((resolve) => {
              const timer = setTimeout(() => resolve(true), 20_000)
              wake = () => {
                clearTimeout(timer)
                resolve(false)
              }
            })
            if (!isQuiet) continue
            seat.check()
            await stream.write(': still here\n\n')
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
