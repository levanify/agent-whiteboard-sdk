import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import {
  SentChange,
  SentUndo,
  fontFiles,
  isRefusal,
  loadFonts,
  roles,
  scene,
  vector,
  type LiveEvent,
  type Refusal,
} from '@agent-whiteboard/engine'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { secureHeaders } from 'hono/secure-headers'
import { streamSSE } from 'hono/streaming'
import { z } from 'zod'
import type { Boards } from './boards.ts'
import type { Rooms } from './live.ts'
import { handleMcp } from './mcp.ts'
import type { Actor, People } from './people.ts'
import type { UploadShelf } from './uploads.ts'

export interface Parts {
  readonly people: People
  readonly boards: Boards
  readonly rooms: Rooms
  readonly uploads: UploadShelf
  /** The address people open, such as https://whiteboard.example.com. */
  readonly origin: string
}
type Env = { Variables: { actor: Actor } }
type Status = 400 | 403 | 404 | 409 | 413 | 429

const cookie = 'agent_whiteboard'
const statuses: Readonly<Record<string, Status>> = {
  not_allowed: 403,
  not_yours: 403,
  not_there: 404,
  deleted: 404,
  changed_since: 409,
  locked: 409,
  too_large: 413,
  too_many: 429,
}
const name = z.string().trim().min(1).max(120),
  title = z.string().trim().min(1).max(200),
  email = z.email().max(200),
  password = z.string().min(10, 'Use a password of at least 10 characters').max(200)
const revision = z.coerce.number().int().nonnegative()

const fontAt = (file: string) => fileURLToPath(import.meta.resolve(`@agent-whiteboard/engine/fonts/${file}`))
let fonts: ReturnType<typeof loadFonts> | undefined
const allFonts = () => (fonts ??= loadFonts((file) => readFile(fontAt(file))))
/** The whole board, or one part of it, as one SVG picture. */
export async function svgOf(reader: ReturnType<Boards['read']>['reader'], region?: { x: number; y: number; width: number; height: number }) {
  const seen = scene(reader).flatMap(({ paint }) => (paint === null ? [] : [paint]))
  const left = Math.min(...seen.map((box) => box.left)) - 24,
    top = Math.min(...seen.map((box) => box.top)) - 24
  const all =
    seen.length === 0
      ? { x: 0, y: 0, width: 400, height: 300 }
      : {
          x: left,
          y: top,
          width: Math.max(...seen.map((box) => box.right)) + 24 - left,
          height: Math.max(...seen.map((box) => box.bottom)) + 24 - top,
        }
  return vector(reader, region ?? all, await allFonts())
}

export function createApp(parts: Parts): Hono<Env> {
  const { people, boards, rooms, uploads, origin } = parts
  const app = new Hono<Env>()
  const secure = origin.startsWith('https:')
  const answer = (c: Context, result: object | undefined | Refusal) =>
    isRefusal(result)
      ? c.json({ refused: result.refused, message: result.message }, statuses[result.refused] ?? 400)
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
  app.use(bodyLimit({ maxSize: 12 * 1024 * 1024, onError: (c) => c.json({ refused: 'too_large', message: 'Send less at a time' }, 413) }))
  app.get('/healthz', (c) => c.text('ok'))
  app.all('/mcp', (c) => handleMcp(parts, c.req.raw))
  app.get('/fonts/:file', async (c) => {
    const file = c.req.param('file')
    if (!fontFiles.some((font) => font.file === file)) return c.notFound()
    return c.body(new Uint8Array(await readFile(fontAt(file))), 200, {
      'Content-Type': 'font/ttf',
      'Cache-Control': 'public, max-age=31536000, immutable',
    })
  })

  // A page on another site can make a browser send the cookie. It cannot make it send our Origin.
  app.use('/api/*', async (c, next) => {
    const hasKey = c.req.header('Authorization') !== undefined
    if (c.req.method !== 'GET' && !hasKey && c.req.header('Origin') !== origin)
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
    const key = /^Bearer (.+)$/.exec(c.req.header('Authorization') ?? '')?.[1]
    const actor = key === undefined ? people.bySession(getCookie(c, cookie) ?? '') : people.byKey(key)
    if (actor === undefined) return c.json({ refused: 'signed_out', message: 'Sign in first' }, 401)
    // A key reaches boards through /mcp. Here it only brings pictures for it.
    if (actor.via === 'agent' && c.req.path !== '/api/uploads')
      return c.json({ refused: 'not_allowed', message: 'Use the tools at /mcp with this key' }, 403)
    c.set('actor', actor)
    return next()
  })
  app.post('/api/sign-out', (c) => {
    people.signOut(getCookie(c, cookie) ?? '')
    deleteCookie(c, cookie, { path: '/', secure })
    return c.json({})
  })
  app.post('/api/uploads', async (c) =>
    answer(c, uploads.add(c.get('actor').person.id, new Uint8Array(await c.req.arrayBuffer()))),
  )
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

  app.get('/api/boards', (c) => c.json({ boards: boards.list(c.get('actor')), deleted: boards.deleted(c.get('actor')) }))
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
    const made = boards.duplicate(c.get('actor'), id(c), (await body(c, z.object({ title }))).title)
    return answer(c, isRefusal(made) ? made : { id: made })
  })

  app.get('/api/boards/:id/members', (c) => {
    const role = boards.access(c.get('actor'), id(c))
    return answer(c, isRefusal(role) ? role : { members: boards.members(id(c)) })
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
      before = c.req.query('before')
    if (isRefusal(role)) return answer(c, role)
    return c.json({ changes: boards.history(id(c), before === undefined ? undefined : revision.parse(before)) })
  })
  app.post('/api/boards/:id/restore', async (c) => {
    const asked = await body(c, z.object({ revision, changeId: z.string().min(8).max(100) }))
    const change = boards.restore(c.get('actor'), id(c), asked.revision, asked.changeId)
    return answer(c, isRefusal(change) ? change : { change })
  })
  app.get('/api/boards/:id/picture.svg', async (c) => {
    const role = boards.access(c.get('actor'), id(c))
    if (isRefusal(role)) return answer(c, role)
    const picture = await svgOf(boards.read(id(c)).reader)
    if (isRefusal(picture)) return answer(c, picture)
    return c.body(new Uint8Array(picture.bytes), 200, {
      'Content-Type': 'image/svg+xml',
      'Content-Security-Policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'",
      'Content-Disposition': 'attachment; filename="board.svg"',
    })
  })
  app.post('/api/boards/:id/here', async (c) => {
    rooms.here(c.get('actor'), id(c), (await body(c, z.object({ place: z.string().max(200) }))).place)
    return c.json({})
  })
  app.get('/api/boards/:id/live', (c) => {
    const actor = c.get('actor'),
      board = id(c),
      token = getCookie(c, cookie) ?? ''
    // A browser that connects again says which change it had last.
    const after = revision.parse(c.req.header('Last-Event-ID') ?? c.req.query('after') ?? 0)
    c.header('X-Accel-Buffering', 'no')
    return streamSSE(c, async (stream) => {
      const queue: LiveEvent[] = []
      let wake = (): void => undefined
      const leave = rooms.join(actor, board, after, (event) => {
        queue.push(event)
        wake()
      })
      stream.onAbort(() => {
        leave()
        wake()
      })
      try {
        while (!stream.aborted && !stream.closed) {
          const event = queue.shift()
          if (event === undefined) {
            const isQuiet = await new Promise<boolean>((resolve) => {
              const timer = setTimeout(() => resolve(true), 20_000)
              wake = () => {
                clearTimeout(timer)
                resolve(false)
              }
            })
            if (!isQuiet) continue
            if (people.bySession(token) === undefined) break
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
        leave()
      }
    })
  })
  app.all('/api/*', (c) => c.json({ refused: 'not_there', message: 'There is nothing at this address' }, 404))
  return app
}
