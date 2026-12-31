import {
  type Board,
  type BoardReader,
  board as boardType,
  type Change,
  type LiveEvent,
  LocalCopy,
  type RawEdit,
} from '@agent-whiteboard/engine'
import { afterEach, expect } from 'vitest'
import { crew, type Reply, type Said, said } from './crew.ts'
import { opened } from './opened.testing.ts'

/** For tests: a server, and people who open boards in browsers and work a change out on their own copy. */
export const origin = 'http://localhost:4400'
export const closing: (() => unknown)[] = []
afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close()
})
export const staff = crew(origin)
export async function start(database?: string) {
  const whiteboard = await opened({ database, origin, people: staff.people })
  closing.push(whiteboard.close)
  return whiteboard
}
type App = Awaited<ReturnType<typeof start>>['app']

export class Browser {
  readonly #app: App
  cookie = ''
  constructor(app: App) {
    this.#app = app
  }
  async send(method: string, path: string, body?: unknown, from = origin): Promise<Reply> {
    const response = await this.#app.request(path, {
      method,
      headers: { Cookie: this.cookie, Origin: from, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    this.cookie = response.headers.get('Set-Cookie')?.split(';')[0] ?? this.cookie
    return { status: response.status, body: await said(response) }
  }
  /** Who sits at it. A new browser belongs to nobody. */
  who: ReturnType<typeof staff.join> | undefined
  signIn(name: string): this {
    this.who = staff.join(name)
    this.cookie = this.who.cookie
    return this
  }
  /** Shares a board of this person, or takes it away. */
  async share(board: string, { who }: Browser, role: string | null): Promise<number> {
    return who === undefined ? 401 : staff.share(this.#app, this.cookie, board, who, role)
  }
  allow(name: string, edits = true): string {
    return staff.people.allow(this.who?.id ?? '', { name, scopes: edits ? ['read', 'write'] : ['read'] })
  }
  async live(board: string, after = 0) {
    const stop = new AbortController()
    const response = await this.#app.request(`/api/boards/${board}/live?after=${after}`, {
      headers: { Cookie: this.cookie },
      signal: stop.signal,
    })
    const reader = response.body?.getReader()
    if (reader === undefined) throw new Error(`No line to ${board}`)
    closing.push(() => {
      stop.abort()
      void reader.cancel().catch(() => undefined)
    })
    let rest = ''
    return async (kind: LiveEvent['kind']): Promise<Said> => {
      for (;;) {
        const at = rest.indexOf('\n\n')
        if (at < 0) {
          const { value, done } = await reader.read()
          if (done) throw new Error('The line ended')
          rest += new TextDecoder().decode(value)
          continue
        }
        const data = /^data: (.*)$/m.exec(rest.slice(0, at))?.[1]
        rest = rest.slice(at + 2)
        const event = data === undefined ? undefined : (JSON.parse(data) as LiveEvent)
        if (event?.kind === kind) return event
      }
    }
  }
}
export let turn = 0
/** Works a change out as a browser does, on its own copy. */
export class Copy {
  readonly #browser: Browser
  readonly #copy: LocalCopy<BoardReader, Board>
  readonly #board: string
  readonly #me: { readonly id: string; readonly name: string }
  constructor(browser: Browser, board: string, me: { id: string; name: string }, snapshot: string, revision: number) {
    this.#browser = browser
    this.#board = board
    this.#me = me
    this.#copy = new LocalCopy(boardType, new TextEncoder().encode(snapshot), revision)
  }
  static async open(browser: Browser, board: string): Promise<Copy> {
    const { person } = (await browser.send('GET', '/api/me')).body
    const { snapshot, revision } = (await browser.send('GET', `/api/boards/${board}`)).body
    return new Copy(browser, board, person, snapshot, revision)
  }
  prepare(...edits: readonly RawEdit[]) {
    const waiting = this.#copy.edit(
      edits,
      {
        ids: { next: () => `${++turn}x` },
        author: this.#me.id,
        authorName: this.#me.name,
        isOwner: true,
        now: new Date().toISOString(),
        upload: () => undefined,
      },
      `change-${++turn}`,
      'Test',
    )
    if ('refusal' in waiting) throw new Error(waiting.refusal.message)
    return {
      changeId: waiting.changeId,
      baseRevision: waiting.base,
      connection: `c_${this.#me.name}`,
      says: waiting.says,
      edits: waiting.recorded.edits,
    }
  }
  async edit(...edits: readonly RawEdit[]): Promise<Reply> {
    const reply = await this.#browser.send('POST', `/api/boards/${this.#board}/changes`, this.prepare(...edits))
    if (reply.status === 200) this.#copy.take(reply.body.change)
    return reply
  }
  take(change: Change) {
    this.#copy.take(change)
  }
  get frames(): Said[] {
    return [...this.#copy.reader.frames.values()]
  }
}
export const box = { edit: 'addFrame', x: 0, y: 0, width: 200, height: 100, label: 'Box', clip: true }

export async function shared(role = 'editor') {
  const { app } = await start()
  const ann = new Browser(app).signIn('ann')
  const board: string = (await ann.send('POST', '/api/boards', { title: 'Plan' })).body.id
  const bob = new Browser(app).signIn('bob')
  expect(await ann.share(board, bob, role)).toBe(200)
  return { app, ann, bob, board }
}

export function pngSize(bytes: Uint8Array) {
  const file = Buffer.from(bytes)
  expect(file.subarray(1, 4).toString()).toBe('PNG')
  return [file.readUInt32BE(16), file.readUInt32BE(20)]
}
export async function withKeys(role: string) {
  const all = await shared(role)
  const keyOf = async (who: Browser, edits: boolean): Promise<string> => who.allow('Claude', edits)
  const send = async (key: string, method: string, path: string, body?: unknown) =>
    all.app.request(`/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  return { ...all, keyOf, send }
}
