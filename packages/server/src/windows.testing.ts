import {
  board as boardType,
  LiveEvent,
  LocalCopy,
  type Meeting,
  mustBe,
  type PersonHere,
  type RawEdit,
  type Role,
} from '@agent-whiteboard/engine'
import { afterEach, expect, vi } from 'vitest'
import { crew, type Reply, said } from './crew.ts'
import { opened } from './opened.testing.ts'

export const origin = 'http://localhost:4400'
export const closing: (() => unknown)[] = []
afterEach(async () => {
  vi.useRealTimers()
  for (const close of closing.splice(0).reverse()) await close()
})
export const staff = crew(origin)
export async function start(database?: string, checkEvery = 50) {
  const { app, close } = await opened({ database, origin, people: staff.people, checkEvery })
  closing.push(close)
  return app
}
export type App = Awaited<ReturnType<typeof start>>
export type Of<Kind extends LiveEvent['kind']> = Extract<LiveEvent, { kind: Kind }>
export const pause = (milliseconds: number) => new Promise((done) => setTimeout(done, milliseconds))

/** One open window. It keeps all it was told, as a page would. */
export class Line {
  readonly heard: LiveEvent[] = []
  isOver = false
  readonly #reader: ReadableStreamDefaultReader<Uint8Array>
  constructor(body: ReadableStream<Uint8Array>) {
    this.#reader = body.getReader()
    void this.#read()
  }
  readonly stop = (): void => void this.#reader.cancel().catch(() => undefined)
  async #read(): Promise<void> {
    const text = new TextDecoder()
    let rest = ''
    try {
      for (;;) {
        const { value, done } = await this.#reader.read()
        if (done) return
        const blocks = (rest + text.decode(value, { stream: true })).split('\n\n')
        rest = blocks.pop() ?? ''
        for (const block of blocks) {
          const data = /^data: (.*)$/m.exec(block)?.[1]
          if (data !== undefined) this.heard.push(mustBe(LiveEvent, JSON.parse(data)))
        }
      }
    } finally {
      this.isOver = true
    }
  }
  all<Kind extends LiveEvent['kind']>(kind: Kind): readonly Of<Kind>[] {
    return this.heard.filter((event): event is Of<Kind> => event.kind === kind)
  }
  async until<T>(look: (line: this) => T | undefined | false): Promise<T> {
    for (let tries = 0; tries < 200; tries++) {
      const found = look(this)
      if (found !== undefined && found !== false) return found
      await pause(10)
    }
    throw new Error(`Never heard. Last: ${JSON.stringify(this.heard.at(-1))}`)
  }
  get me(): string {
    return this.all('joined')[0]?.connection ?? ''
  }
  get people(): readonly PersonHere[] {
    return this.all('people').at(-1)?.people ?? []
  }
  get meeting(): Meeting {
    return this.all('meeting').at(-1)?.meeting ?? { timer: null, vote: null, round: null }
  }
}
export class Browser {
  readonly app: App
  readonly who: ReturnType<typeof staff.join>
  readonly cookie: string
  constructor(app: App, who = staff.join('Ann Lee'), cookie = who.cookie) {
    this.app = app
    this.who = who
    this.cookie = cookie
  }
  async send(method: string, path: string, body?: unknown): Promise<Reply> {
    const response = await this.app.request(path, {
      method,
      headers: { Cookie: this.cookie, Origin: origin, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: response.status, body: await said(response) }
  }
  async open(board: string): Promise<Line> {
    const response = await this.app.request(`/api/boards/${board}/live?after=0`, { headers: { Cookie: this.cookie } })
    if (response.body === null) throw new Error('No line')
    const line = new Line(response.body)
    closing.push(line.stop)
    await line.until((one) => one.all('people').length > 0 || one.isOver)
    return line
  }
}
export const room = async (...roles: readonly Role[]) => roomOn(await start(), roles)
export async function roomOn(app: App, roles: readonly Role[] = []) {
  const ann = new Browser(app)
  const board: string = (await ann.send('POST', '/api/boards', { title: 'Plan' })).body.id
  const path = `/api/boards/${board}`
  const others: Browser[] = []
  for (const [at, role] of roles.entries()) {
    const guest = new Browser(app, staff.join(`Guest ${at}`))
    expect(await staff.share(app, ann.cookie, board, guest.who, role)).toBe(200)
    others.push(guest)
  }
  const idOf = async ({ who }: Browser): Promise<string> => who.id
  const remove = ({ who }: Browser) => staff.share(app, ann.cookie, board, who, null)
  return { app, ann, board, path, others, idOf, remove }
}
export async function agentOf(who: Browser, name = 'Claude') {
  const key = staff.people.allow(who.who.id, { name })
  return async (method: string, path: string, body?: unknown): Promise<Reply> => {
    const response = await who.app.request(`/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: response.status, body: await said(response) }
  }
}
export const box = (id: string, x = 0) => ({
  edit: 'addFrame',
  id,
  x,
  y: 0,
  width: 200,
  height: 100,
  label: id,
  clip: true,
})
export const batch = (revision: number, ...edits: readonly RawEdit[]) => ({ revision, says: 'Test', edits })
/** Works a change out on a copy, as a page does. */
export async function prepared(
  who: Browser,
  board: string,
  members: readonly { id: string; name: string }[],
  edit: RawEdit,
) {
  const { person } = (await who.send('GET', '/api/me')).body
  const { snapshot, revision } = (await who.send('GET', `/api/boards/${board}`)).body
  const copy = new LocalCopy(boardType, new TextEncoder().encode(snapshot), revision)
  const now = new Date().toISOString(),
    ids = { next: () => crypto.randomUUID().replaceAll('-', '') }
  const done = copy.edit(
    [edit],
    { ids, author: person.id, authorName: person.name, members, now, upload: () => undefined },
    ids.next(),
    'Test',
  )
  if ('refusal' in done) throw new Error(done.refusal.message)
  const { changeId, base, says, recorded } = done
  return { changeId, baseRevision: base, connection: 'c_test', says, edits: recorded.edits }
}

/** Everything that somebody can get of a board with their pages and their agents, as one text. */
export async function allThat(who: Browser, line: Line, path: string): Promise<string> {
  const agent = await agentOf(who, 'Reader'),
    v1 = path.replace('/api', '')
  const pages = await Promise.all(['', '/history', '/sharing'].map((page) => who.send('GET', path + page))),
    reads = await Promise.all(['', '/meeting', '/history', '/svg', '/check'].map((page) => agent('GET', v1 + page))),
    file = await agent('POST', `${v1}/file`, { format: 'board' })
  expect([...pages, ...reads, file].map(({ status }) => status)).toEqual(Array(9).fill(200))
  return JSON.stringify([line.heard, pages, reads, file])
}
export const noteOf = (round: string, id: string, words: string, x = 0) => ({ round, id, x, y: 0, words })
export async function roundIn({ ann, path }: Pick<Awaited<ReturnType<typeof room>>, 'ann' | 'path'>): Promise<string> {
  expect((await ann.send('POST', `${path}/round`)).status).toBe(200)
  const line = await ann.open(path.split('/')[3] ?? '')
  const id = await line.until((one) => one.meeting.round?.id)
  line.stop()
  return id
}
export const labelsOn = async (who: Browser, path: string): Promise<readonly string[]> =>
  boardLabels((await who.send('GET', path)).body.snapshot)
export const boardLabels = (snapshot: string): readonly string[] =>
  Array.from(boardType.open(new TextEncoder().encode(snapshot)).frames.values(), ({ label }) => label)
