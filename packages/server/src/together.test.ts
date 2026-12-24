import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  board as boardType,
  LiveEvent,
  LocalCopy,
  type Meeting,
  type PersonHere,
  type RawEdit,
  type Role,
  viewOf,
} from '@agent-whiteboard/engine'
import { afterEach, expect, test, vi } from 'vitest'
import { createWhiteboard } from './index.ts'
import { mostWindows } from './live.ts'

const origin = 'http://localhost:4400'
const closing: (() => void)[] = []
afterEach(() => {
  vi.useRealTimers()
  for (const close of closing.splice(0)) close()
})
function start(database = ':memory:') {
  const { app, close } = createWhiteboard({ database, origin })
  closing.push(close)
  return app
}
type App = ReturnType<typeof start>
type Of<Kind extends LiveEvent['kind']> = Extract<LiveEvent, { kind: Kind }>
interface Reply {
  readonly status: number
  // biome-ignore lint/suspicious/noExplicitAny: each test looks at the part it asked for
  readonly body: any
}
const pause = (milliseconds: number) => new Promise((done) => setTimeout(done, milliseconds))

/** One open window. It keeps all it was told, as a page would. */
class Line {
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
          if (data !== undefined) this.heard.push(LiveEvent.parse(JSON.parse(data)))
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
class Browser {
  readonly app: App
  cookie = ''
  constructor(app: App) {
    this.app = app
  }
  async send(method: string, path: string, body?: unknown): Promise<Reply> {
    const response = await this.app.request(path, {
      method,
      headers: { Cookie: this.cookie, Origin: origin, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    this.cookie = response.headers.get('Set-Cookie')?.split(';')[0] ?? this.cookie
    return { status: response.status, body: await response.json() }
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
async function room(...roles: readonly Role[]) {
  const app = start()
  const ann = new Browser(app)
  await ann.send('POST', '/api/sign-up', { name: 'Ann Lee', email: 'ann@example.com', password: 'long enough 1' })
  const board: string = (await ann.send('POST', '/api/boards', { title: 'Plan' })).body.id
  const path = `/api/boards/${board}`
  const others: Browser[] = []
  for (const [at, role] of roles.entries()) {
    const email = `guest${at}@example.com`
    const { invite } = (await ann.send('POST', `${path}/members`, { email, role })).body
    const guest = new Browser(app)
    const { status } = await guest.send('POST', '/api/sign-up', {
      name: `Guest ${at}`,
      email,
      password: 'long enough 1',
      invite: new URL(invite).searchParams.get('invite'),
    })
    expect(status).toBe(200)
    others.push(guest)
  }
  const idOf = async (who: Browser): Promise<string> => (await who.send('GET', '/api/me')).body.person.id
  const remove = async (who: Browser) => ann.send('DELETE', `${path}/members/${await idOf(who)}`)
  return { app, ann, board, path, others, idOf, remove }
}
async function agentOf(who: Browser, name = 'Claude') {
  const { key } = (await who.send('POST', '/api/keys', { name, edits: true })).body
  return async (method: string, path: string, body?: unknown): Promise<Reply> => {
    const response = await who.app.request(`/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: response.status, body: await response.json() }
  }
}
const box = (id: string, x = 0) => ({ edit: 'addFrame', id, x, y: 0, width: 200, height: 100, label: id, clip: true })
const batch = (revision: number, ...edits: readonly RawEdit[]) => ({ revision, says: 'Test', edits })
/** Works a change out on a copy, as a page does. */
async function prepared(who: Browser, board: string, members: readonly { id: string; name: string }[], edit: RawEdit) {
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

test('each window has its own pointer, and nothing of it is kept', async () => {
  const { ann, others, board, path } = await room('viewer')
  const [bob] = others
  if (bob === undefined) throw new Error('No guest')
  const first = await ann.open(board),
    second = await ann.open(board),
    theirs = await bob.open(board)
  expect((await first.until((line) => line.people.length === 3 && line.people)).map(({ name }) => name)).toEqual([
    'Ann Lee',
    'Ann Lee',
    'Guest 0',
  ])
  const say = (line: Line, here: object) => ann.send('POST', `${path}/here`, { connection: line.me, here })
  expect((await say(first, { pointer: { x: 10, y: 20 }, chosen: ['b_1'] })).status).toBe(200)
  await say(first, { pointer: { x: 11, y: 21 }, laser: [{ x: 11, y: 21 }] })
  const moved = await theirs.until((line) => line.all('moved')[0]?.moved)
  expect(moved).toEqual([
    { connection: first.me, here: { pointer: { x: 11, y: 21 }, chosen: ['b_1'], laser: [{ x: 11, y: 21 }] } },
  ])
  await say(second, { pointer: { x: 500, y: 500 } })
  await theirs.until((line) => line.all('moved').some((one) => one.moved[0]?.connection === second.me))
  expect(first.all('moved').flatMap((one) => one.moved.map(({ connection }) => connection))).toEqual([second.me])

  const late = await bob.open(board)
  expect(late.people.find(({ connection }) => connection === first.me)?.here).toEqual({
    pointer: { x: 11, y: 21 },
    chosen: ['b_1'],
  })
  first.stop()
  await late.until((line) => !line.people.some(({ connection }) => connection === first.me))
  expect((await ann.send('GET', path)).body.revision).toBe(0)
  expect((await ann.send('GET', `${path}/history`)).body.changes).toEqual([])
})

test('nobody speaks for the window of another, says too much, or says it too often', async () => {
  const { ann, others, board, path } = await room('editor')
  const [bob] = others
  if (bob === undefined) throw new Error('No guest')
  const mine = await ann.open(board),
    theirs = await bob.open(board)
  const say = (connection: string, here: object) => bob.send('POST', `${path}/here`, { connection, here })
  expect((await say(mine.me, { pointer: { x: 1, y: 1 } })).status).toBe(404)
  expect((await say(theirs.me, { chosen: Array(201).fill('b_1') })).status).toBe(400)
  expect((await say(theirs.me, { note: 'hello' })).status).toBe(400)
  expect((await say(theirs.me, { chosen: ['b_1'.repeat(20_000)] })).status).toBe(413)
  expect(
    (await bob.send('POST', `${path}/react`, { connection: theirs.me, emoji: 'words', at: { x: 0, y: 0 } })).status,
  ).toBe(400)
  const many = await Promise.all(Array.from({ length: 100 }, (_, x) => say(theirs.me, { pointer: { x, y: 0 } })))
  expect(many.filter(({ status }) => status === 429).length).toBeGreaterThan(20)
  await mine.until((line) => line.all('moved').length > 0)
  expect(mine.all('moved').length).toBeLessThan(20)
})

test('a reaction reaches everybody, and only editors call others to them', async () => {
  const { ann, others, board, path } = await room('viewer')
  const [bob] = others
  if (bob === undefined) throw new Error('No guest')
  const mine = await ann.open(board),
    theirs = await bob.open(board)
  await bob.send('POST', `${path}/react`, { connection: theirs.me, emoji: '🎉', at: { x: 3, y: 4 } })
  const [seen] = await mine.until((line) => line.all('reacted').length > 0 && line.all('reacted'))
  expect(seen?.reacted).toEqual({ connection: theirs.me, emoji: '🎉', at: { x: 3, y: 4 } })
  expect((await bob.send('POST', `${path}/gather`, { connection: theirs.me })).status).toBe(403)
  expect((await ann.send('POST', `${path}/gather`, { connection: mine.me })).status).toBe(200)
  expect(await theirs.until((line) => line.all('gathered')[0])).toMatchObject({ connection: mine.me, name: 'Ann Lee' })
  expect(mine.all('gathered')).toEqual([])
})

test('a timer is right for somebody who comes late, and only editors touch it', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-01T10:00:00Z') })
  const { ann, others, board, path } = await room('commenter')
  const [bob] = others
  if (bob === undefined) throw new Error('No guest')
  const step = (who: Browser, body: object) => who.send('POST', `${path}/timer`, body)
  expect((await step(bob, { do: 'start', seconds: 60 })).status).toBe(403)
  expect((await step(ann, { do: 'start', seconds: 0 })).status).toBe(400)
  expect((await step(ann, { do: 'start', seconds: 300 })).status).toBe(200)
  vi.setSystemTime(new Date('2026-01-01T10:02:00Z'))
  const late = await bob.open(board)
  expect(late.meeting.timer).toEqual({ byName: 'Ann Lee', length: 300_000, left: 180_000, running: true })
  await step(ann, { do: 'pause' })
  vi.setSystemTime(new Date('2026-01-01T11:00:00Z'))
  await step(ann, { do: 'pause' })
  expect((await bob.open(board)).meeting.timer).toMatchObject({ left: 180_000, running: false })
  await step(ann, { do: 'resume' })
  vi.setSystemTime(new Date('2026-01-01T11:03:10Z'))
  expect((await bob.open(board)).meeting.timer).toMatchObject({ left: 0 })
  expect((await step(ann, { do: 'pause' })).status).toBe(404)
  vi.setSystemTime(new Date('2026-01-01T11:10:00Z'))
  expect((await bob.open(board)).meeting.timer).toBeNull()
  await step(ann, { do: 'start', seconds: 60 })
  await step(ann, { do: 'stop' })
  await late.until((line) => line.meeting.timer === null)
})

test('commenters and up vote, and nobody learns how before the vote is closed', async () => {
  const { ann, others, board, path } = await room('commenter', 'viewer')
  const [bob, eve] = others
  if (bob === undefined || eve === undefined) throw new Error('No guests')
  const agent = await agentOf(ann)
  await agent('POST', `/boards/${board}/edits`, batch(0, box('b_1'), box('b_2', 300), box('b_3', 600)))
  const ask = { frames: ['b_1', 'b_2'], each: 3 }
  expect((await bob.send('POST', `${path}/vote`, ask)).status).toBe(403)
  expect((await ann.send('POST', `${path}/vote`, { ...ask, frames: ['b_9'] })).status).toBe(404)
  expect((await ann.send('POST', `${path}/vote`, ask)).status).toBe(200)
  expect((await ann.send('POST', `${path}/vote`, ask)).body.message).toContain('Close it first')
  const lines = { ann: await ann.open(board), bob: await bob.open(board), eve: await eve.open(board) }
  const vote = lines.ann.meeting.vote?.id ?? ''
  const cast = (who: Browser, ...votes: string[]) => who.send('POST', `${path}/ballot`, { vote, votes })
  expect((await cast(eve, 'b_1')).status).toBe(403)
  expect((await cast(bob, 'b_1', 'b_1', 'b_2', 'b_2')).status).toBe(400)
  expect((await cast(bob, 'b_3')).status).toBe(400)
  expect((await cast(bob, 'b_1')).status).toBe(200)
  expect((await cast(bob, 'b_2', 'b_2')).status).toBe(200)
  expect((await cast(ann, 'b_1')).status).toBe(200)

  await lines.eve.until((line) => line.meeting.vote?.voted === 2)
  expect(lines.eve.meeting.vote).toEqual({ state: 'open', id: vote, byName: 'Ann Lee', ...ask, voted: 2, mine: [] })
  expect(lines.ann.meeting.vote).toMatchObject({ mine: ['b_1'] })
  expect(lines.bob.meeting.vote).toMatchObject({ mine: ['b_2', 'b_2'] })
  const early = (await agent('GET', `/boards/${board}/meeting`)).body.vote
  expect(Object.keys(early).sort()).toEqual(['byName', 'each', 'frames', 'id', 'state', 'voted'])
  const named = { vote, votes: ['b_1'], person: lines.ann.people[0]?.id }
  expect((await bob.send('POST', `${path}/ballot`, named)).status).toBe(400)
  expect((await bob.send('POST', `${path}/vote/${vote}/close`)).status).toBe(403)

  const closed = await agent('POST', `/boards/${board}/vote/${vote}/close`, {})
  expect(closed.body.vote).toMatchObject({
    state: 'closed',
    totals: [
      { frame: 'b_2', votes: 2, label: 'b_2' },
      { frame: 'b_1', votes: 1, label: 'b_1' },
    ],
  })
  await lines.bob.until((line) => line.meeting.vote?.state === 'closed')
  const [before, after] = ['open', 'closed'].map((state) =>
    [...lines.bob.all('meeting'), ...lines.eve.all('meeting')].filter(({ meeting }) => meeting.vote?.state === state),
  )
  expect(JSON.stringify(before)).not.toContain('totals')
  expect(JSON.stringify(after)).not.toContain('mine')
  expect((await cast(bob, 'b_1')).status).toBe(409)
  expect((await ann.send('DELETE', `${path}/vote/${vote}`)).status).toBe(200)
  await lines.bob.until((line) => line.meeting.vote === null)
})

test('an agent cannot vote for its person, but can run a timer and a vote', async () => {
  const { ann, board } = await room()
  const agent = await agentOf(ann)
  await agent('POST', `/boards/${board}/edits`, batch(0, box('b_1')))
  expect((await agent('POST', `/boards/${board}/timer`, { do: 'start', seconds: 90 })).body.timer).toMatchObject({
    byName: 'Claude for Ann Lee',
    length: 90_000,
  })
  const { vote } = (await agent('POST', `/boards/${board}/vote`, { frames: ['b_1'] })).body
  expect(vote).toMatchObject({ state: 'open', each: 3 })
  const ballot = { vote: vote.id, votes: ['b_1'] }
  expect((await agent('POST', `/boards/${board}/ballot`, ballot)).status).toBe(404)
  const key = (await ann.send('POST', '/api/keys', { name: 'Voter', edits: true })).body.key
  const direct = await ann.app.request(`/api/boards/${board}/ballot`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, Origin: origin },
    body: JSON.stringify(ballot),
  })
  expect(direct.status).toBe(401)
})

test('ballots are still there after a restart, and an older database gets room for them', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'whiteboard-')),
    file = join(folder, 'boards.db')
  try {
    const first = createWhiteboard({ database: file, origin })
    const ann = new Browser(first.app)
    await ann.send('POST', '/api/sign-up', { name: 'Ann', email: 'ann@example.com', password: 'long enough 1' })
    const board = (await ann.send('POST', '/api/boards', { title: 'Plan' })).body.id
    await (await agentOf(ann))('POST', `/boards/${board}/edits`, batch(0, box('b_1')))
    first.close()
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(file)
    db.exec('DROP TABLE seen_comments; DROP TABLE previews; DROP TABLE versions; DROP TABLE filed; DROP TABLE folders;')
    db.exec('DROP TABLE drafts; DROP TABLE rounds; DROP TABLE templates')
    db.exec('DROP TABLE ballots; DROP TABLE votes; DROP TABLE timers; PRAGMA user_version = 1')
    db.close()

    const again = new Browser(start(file))
    again.cookie = ann.cookie
    await again.send('POST', `/api/boards/${board}/vote`, { frames: ['b_1'], each: 1 })
    const { id } = (await again.open(board)).meeting.vote ?? { id: '' }
    await again.send('POST', `/api/boards/${board}/ballot`, { vote: id, votes: ['b_1'] })
    for (const close of closing.splice(0)) close()

    const third = new Browser(start(file))
    third.cookie = ann.cookie
    expect((await third.open(board)).meeting.vote).toMatchObject({ state: 'open', voted: 1, mine: ['b_1'] })
  } finally {
    for (const close of closing.splice(0)) close()
    rmSync(folder, { recursive: true })
  }
})

test('whoever loses access loses the open board at once, with all that goes with it', async () => {
  const { ann, others, board, path, remove } = await room('editor', 'viewer')
  const [bob, eve] = others
  if (bob === undefined || eve === undefined) throw new Error('No guests')
  const agent = await agentOf(ann),
    theirs = await agentOf(bob, 'Helper')
  await agent('POST', `/boards/${board}/edits`, batch(0, box('b_1')))
  await ann.send('POST', `${path}/vote`, { frames: ['b_1'], each: 1 })
  await theirs('GET', `/boards/${board}`)
  const line = await bob.open(board),
    watching = await eve.open(board)
  const vote = line.meeting.vote?.id ?? '',
    comment = await prepared(bob, board, [], { edit: 'addComment', at: 'b_1', text: 'Late' })
  await watching.until(({ people }) => people.some(({ name }) => name === 'Helper for Guest 0'))
  await remove(bob)
  await line.until((one) => one.isOver)
  expect(line.heard.at(-1)).toEqual({ kind: 'closed', why: 'no_access' })
  await agent('POST', `/boards/${board}/edits`, batch(1, box('b_2', 300)))
  await ann.send('POST', `${path}/timer`, { do: 'start', seconds: 60 })
  await pause(60)
  expect(line.heard.at(-1)).toEqual({ kind: 'closed', why: 'no_access' })
  await watching.until(({ people }) => !people.some(({ name }) => name.includes('Guest 0')))
  const tries = [
    ['here', { connection: line.me, here: { pointer: { x: 0, y: 0 } } }],
    ['react', { connection: line.me, emoji: '👍', at: { x: 0, y: 0 } }],
    ['gather', { connection: line.me }],
    ['timer', { do: 'stop' }],
    ['ballot', { vote, votes: ['b_1'] }],
    ['vote', { frames: ['b_1'], each: 1 }],
    [`vote/${vote}/close`, {}],
    ['changes', comment],
  ] as const
  for (const [what, body] of tries)
    expect([what, (await bob.send('POST', `${path}/${what}`, body)).status]).toEqual([what, 404])
  expect((await theirs('GET', `/boards/${board}/meeting`)).status).toBe(404)
  expect((await bob.open(board)).heard).toEqual([{ kind: 'closed', why: 'no_access' }])
})

test('signing out ends the open board of that session at once, and of no other', async () => {
  const { ann, others, board } = await room('editor')
  const [bob] = others
  if (bob === undefined) throw new Error('No guest')
  const elsewhere = new Browser(bob.app)
  await elsewhere.send('POST', '/api/sign-in', { email: 'guest0@example.com', password: 'long enough 1' })
  const line = await bob.open(board),
    other = await elsewhere.open(board)
  await bob.send('POST', '/api/sign-out', {})
  await line.until((one) => one.isOver)
  expect(line.heard.at(-1)).toEqual({ kind: 'closed', why: 'signed_out' })
  await (await agentOf(ann))('POST', `/boards/${board}/edits`, batch(0, box('b_1')))
  await other.until((one) => one.all('changed')[0])
  expect(line.all('changed')).toEqual([])
})

test('a session that runs out ends a busy board before the next change is sent', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-01T10:00:00Z') })
  const { ann, others, board } = await room('editor')
  const [bob] = others
  if (bob === undefined) throw new Error('No guest')
  const line = await bob.open(board),
    agent = await agentOf(ann)
  vi.setSystemTime(new Date('2026-02-05T10:00:00Z'))
  await agent('POST', `/boards/${board}/edits`, batch(0, box('b_1')))
  await line.until((one) => one.isOver)
  expect(line.all('changed')).toEqual([])
  expect(line.heard.at(-1)).toEqual({ kind: 'closed', why: 'signed_out' })
})

test('a change that is still arriving when its person signs out is not made', async () => {
  const { ann, others, board, path } = await room('editor')
  const [bob] = others
  if (bob === undefined) throw new Error('No guest')
  const change = JSON.stringify(await prepared(bob, board, [], box('b_1')))
  let finish = (): void => undefined
  const slowly = new ReadableStream({
    start: (stream) => {
      const bytes = new TextEncoder().encode(change)
      stream.enqueue(bytes.slice(0, 10))
      finish = () => {
        stream.enqueue(bytes.slice(10))
        stream.close()
      }
    },
  })
  const cookie = bob.cookie
  const answer = bob.app.request(`${path}/changes`, {
    method: 'POST',
    headers: { Cookie: cookie, Origin: origin },
    body: slowly,
    duplex: 'half',
  } as RequestInit)
  await pause(20)
  await bob.send('POST', '/api/sign-out', {})
  finish()
  expect((await answer).status).toBe(401)
  expect((await ann.send('GET', path)).body.revision).toBe(0)
})

test('an agent is shown under its own name, where it works', async () => {
  const { ann, board, idOf } = await room()
  const line = await ann.open(board),
    agent = await agentOf(ann)
  await agent('POST', `/boards/${board}/edits`, batch(0, box('b_1'), box('b_2', 300)))
  const shown = await line.until(({ people }) => people.find(({ via }) => via === 'agent'))
  expect(shown).toMatchObject({
    id: await idOf(ann),
    name: 'Claude for Ann Lee',
    here: { chosen: ['b_1', 'b_2'], pointer: { x: 400, y: 50 } },
  })
  expect(line.people).toHaveLength(2)
})

test('what an agent changed is marked for a moment, and the agent stays in sight', async () => {
  const { ann, board } = await room()
  const line = await ann.open(board),
    agent = await agentOf(ann)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
  await agent('POST', `/boards/${board}/edits`, batch(0, box('b_1')))
  const marked = (chosen: readonly string[]) =>
    line.until(({ people }) => people.find(({ via, here }) => via === 'agent' && here.chosen?.length === chosen.length))
  await marked(['b_1'])
  vi.advanceTimersByTime(4_000)
  expect(await marked([])).toMatchObject({ here: { pointer: { x: 100, y: 50 } } })
})

test('only somebody who can open the board can be mentioned', async () => {
  const { ann, others, board, path, idOf, remove } = await room('commenter')
  const [bob] = others
  if (bob === undefined) throw new Error('No guest')
  const agent = await agentOf(ann),
    guest = { id: await idOf(bob), name: 'Guest 0' }
  await agent('POST', `/boards/${board}/edits`, batch(0, box('b_1')))
  expect((await agent('GET', `/boards/${board}`)).body.people).toEqual([
    { id: await idOf(ann), name: 'Ann Lee' },
    guest,
  ])
  const say = { edit: 'addComment', at: 'b_1', text: 'Ask @guest 0 and @Zoe, not bob@guest 0' }
  await agent('POST', `/boards/${board}/edits`, batch(1, say))
  expect((await agent('GET', `/boards/${board}`)).body.comments).toMatchObject([{ mentions: [guest] }])

  const line = await ann.open(board)
  expect(line.all('members').at(-1)?.members).toContainEqual(guest)
  const zoe = { id: 'u_zoe', name: 'Zoe' }
  const toZoe = await prepared(ann, board, [zoe], { ...say, text: 'Look, @Zoe' })
  expect((await ann.send('POST', `${path}/changes`, toZoe)).body.message).toContain('Only people who can open')
  const toBob = await prepared(ann, board, [guest], { ...say, text: 'Look, @Guest 0' })
  expect((await ann.send('POST', `${path}/changes`, toBob)).status).toBe(200)
  const another = await prepared(ann, board, [guest], { ...say, text: 'Look, @Guest 0' })
  await remove(bob)
  await line.until((one) => one.all('members').at(-1)?.members.length === 1)
  expect((await ann.send('POST', `${path}/changes`, another)).status).toBe(403)
})

test('one person can open many windows, but not without end', async () => {
  const { ann, board } = await room()
  const lines: Line[] = []
  for (let at = 0; at < mostWindows; at++) lines.push(await ann.open(board))
  expect(lines.some((line) => line.all('closed').length > 0)).toBe(false)
  expect((await ann.open(board)).heard).toEqual([{ kind: 'closed', why: 'too_many_windows' }])
  lines[0]?.stop()
  await pause(20)
  expect((await ann.open(board)).all('joined')).toHaveLength(1)
})

test('an agent that draws a loose line is shown at that line', async () => {
  const { ann, board } = await room()
  const line = await ann.open(board),
    agent = await agentOf(ann)
  const loose = { edit: 'connectFrames', id: 'e_1', from: { x: 0, y: 0 }, to: { x: 200, y: 0 }, label: '' }
  expect((await agent('POST', `/boards/${board}/edits`, batch(0, loose))).status).toBe(200)
  const shown = await line.until(({ people }) => people.find(({ via }) => via === 'agent'))
  expect(shown.here).toEqual({ chosen: ['e_1'], pointer: { x: 100, y: 0 } })
})

/** Everything that somebody can get of a board with their pages and their agents, as one text. */
async function allThat(who: Browser, line: Line, path: string): Promise<string> {
  const agent = await agentOf(who, 'Reader'),
    v1 = path.replace('/api', '')
  const pages = await Promise.all(['', '/history', '/members'].map((page) => who.send('GET', path + page))),
    reads = await Promise.all(['', '/meeting', '/history', '/svg', '/check'].map((page) => agent('GET', v1 + page))),
    file = await agent('POST', `${v1}/file`, { format: 'board' })
  expect([...pages, ...reads, file].map(({ status }) => status)).toEqual(Array(9).fill(200))
  return JSON.stringify([line.heard, pages, reads, file])
}
const noteOf = (round: string, id: string, words: string, x = 0) => ({ round, id, x, y: 0, words })
async function roundIn({ ann, path }: Pick<Awaited<ReturnType<typeof room>>, 'ann' | 'path'>): Promise<string> {
  expect((await ann.send('POST', `${path}/round`)).status).toBe(200)
  const line = await ann.open(path.split('/')[3] ?? '')
  const id = await line.until((one) => one.meeting.round?.id)
  line.stop()
  return id
}
const labelsOn = async (who: Browser, path: string): Promise<readonly string[]> =>
  boardLabels((await who.send('GET', path)).body.snapshot)
const boardLabels = (snapshot: string): readonly string[] =>
  Array.from(boardType.open(new TextEncoder().encode(snapshot)).frames.values(), ({ label }) => label)

test('what somebody writes privately reaches nobody else before the reveal, and then everybody', async () => {
  const here = await room('editor', 'viewer'),
    { ann, board, path, others, idOf } = here,
    [ben, vic] = others as [Browser, Browser]
  const [anns, bens, vics] = [await ann.open(board), await ben.open(board), await vic.open(board)]
  const round = await roundIn(here)
  expect((await ben.send('POST', `${path}/private-note`, noteOf(round, 'b_ben', 'PLUM'))).status).toBe(200)
  expect((await ann.send('POST', `${path}/private-note`, noteOf(round, 'b_ann', 'PEAR', 200))).status).toBe(200)
  // Others see that a note is there and whose, and its writer sees the words.
  const [seen, own] = [
    await anns.until((line) => line.meeting.round?.notes.length === 2 && line.meeting.round.notes),
    await bens.until((line) => line.meeting.round?.notes.length === 2 && line.meeting.round.notes),
  ]
  expect(seen[0]).toEqual({ whose: 'theirs', id: 'b_ben', byName: 'Guest 0', x: 0, y: 0 })
  expect(own[0]).toEqual({ whose: 'mine', id: 'b_ben', byName: 'Guest 0', x: 0, y: 0, words: 'PLUM' })
  // Changing only the words is told to nobody else, not even that it happened.
  const told = vics.all('meeting').length
  await ben.send('POST', `${path}/private-note`, noteOf(round, 'b_ben', 'PLUM TREE'))
  await bens.until((line) => JSON.stringify(line.meeting).includes('PLUM TREE'))
  await pause(60)
  expect(vics.all('meeting')).toHaveLength(told)
  expect(await allThat(ann, anns, path)).not.toContain('PLUM')
  expect(await allThat(vic, vics, path)).not.toMatch(/PLUM|PEAR/)
  // Not even the agent of the writer reads them.
  const agent = await agentOf(ben)
  expect(JSON.stringify((await agent('GET', `/boards/${board}/meeting`)).body)).not.toContain('PLUM')
  // Only editors reveal.
  expect((await vic.send('POST', `${path}/round/${round}/reveal`)).status).toBe(403)
  expect((await ann.send('POST', `${path}/round/${round}/reveal`)).status).toBe(200)
  await vics.until((line) => line.meeting.round === null && line.all('changed').length === 1)
  expect(await labelsOn(vic, path)).toEqual(['PLUM TREE', 'PEAR'])
  const [change] = vics.all('changed')
  expect(change?.change.says).toBe('Reveal 2 private notes')
  const { frames } = boardType.open(new TextEncoder().encode((await vic.send('GET', path)).body.snapshot))
  expect(Array.from(frames.values(), ({ noteOwner }) => noteOwner)).toEqual([await idOf(ben), await idOf(ann)])
  // It is one step to undo and to do again.
  const undone = await ann.send('POST', `${path}/undo`, {
    changeId: 'undo-reveal',
    connection: 'c',
    undoes: change?.change.id,
  })
  expect(await labelsOn(vic, path)).toEqual([])
  const again = { changeId: 'redo-reveal', connection: 'c', undoes: undone.body.change.id }
  expect((await ann.send('POST', `${path}/undo`, again)).status).toBe(200)
  expect(await labelsOn(vic, path)).toEqual(['PLUM TREE', 'PEAR'])
})
test('a second reveal and a note that comes too late are refused, and nothing is there twice', async () => {
  const here = await room('editor'),
    { ann, path, others } = here,
    [ben] = others as [Browser]
  const round = await roundIn(here)
  await ben.send('POST', `${path}/private-note`, noteOf(round, 'b_ben', 'Plum'))
  expect(await roundIn(here)).toBe(round)
  const both = await Promise.all([ann, ben].map((who) => who.send('POST', `${path}/round/${round}/reveal`)))
  expect(both.map(({ status }) => status).toSorted()).toEqual([200, 409])
  const late = await ben.send('POST', `${path}/private-note`, noteOf(round, 'b_ben', 'Plum tree'))
  expect([late.status, late.body.message]).toEqual([409, 'These private notes are revealed already'])
  // Nor does it slip into the next round.
  const next = await roundIn(here)
  expect(next).not.toBe(round)
  expect((await ben.send('POST', `${path}/private-note`, noteOf(round, 'b_late', 'Late'))).status).toBe(409)
  expect((await ben.send('POST', `${path}/private-note`, noteOf(next, 'b_ben', 'Again'))).body.message).toMatch(
    /not on the board yet/,
  )
  expect(await labelsOn(ann, path)).toEqual(['Plum'])
  // A round without notes just ends.
  expect((await ann.send('POST', `${path}/round/${next}/reveal`)).status).toBe(200)
  expect(await labelsOn(ann, path)).toEqual(['Plum'])
})
test('nobody touches the private note of somebody else', async () => {
  const here = await room('editor', 'commenter'),
    { ann, board, path, others } = here,
    [ben, cat] = others as [Browser, Browser]
  const round = await roundIn(here),
    line = await ben.open(board)
  await ben.send('POST', `${path}/private-note`, noteOf(round, 'b_ben', 'Plum'))
  expect((await ann.send('POST', `${path}/private-note`, noteOf(round, 'b_ben', 'Mine now'))).status).toBe(400)
  expect((await ann.send('DELETE', `${path}/private-note/b_ben`)).status).toBe(403)
  expect((await cat.send('POST', `${path}/private-note`, noteOf(round, 'b_cat', 'Kiwi'))).status).toBe(403)
  // Nor from another board, where the ID is not taken.
  const elsewhere = `/api/boards/${(await ann.send('POST', '/api/boards', { title: 'Other' })).body.id}`,
    other = await roundIn({ ann, path: elsewhere })
  expect((await ann.send('POST', `${elsewhere}/private-note`, noteOf(other, 'b_ben', 'Mine now'))).status).toBe(400)
  const mine = await line.until((one) => one.meeting.round?.notes[0])
  expect(mine).toMatchObject({ whose: 'mine', words: 'Plum' })
  // Somebody puts a frame with the same ID on the board. That does not hold up the reveal.
  const agent = await agentOf(ann)
  expect((await agent('POST', `/boards/${board}/edits`, batch(0, box('b_ben')))).status).toBe(200)
  expect((await ann.send('POST', `${path}/round/${round}/reveal`)).status).toBe(200)
  expect(await labelsOn(ann, path)).toEqual(['b_ben', 'Plum'])
  expect((await ben.send('DELETE', `${path}/private-note/b_ben`)).status).toBe(409)
})
test('whoever loses access takes their private notes along, and whoever only leaves does not', async () => {
  const here = await room('editor', 'editor', 'editor'),
    { ann, board, path, others, remove } = here,
    [ben, cat, dan] = others as [Browser, Browser, Browser]
  const round = await roundIn(here),
    line = await ann.open(board),
    bens = await ben.open(board)
  for (const [who, id, words] of [
    [ben, 'b_ben', 'Plum'],
    [cat, 'b_cat', 'Kiwi'],
    [dan, 'b_dan', 'Lime'],
  ] as const)
    await who.send('POST', `${path}/private-note`, noteOf(round, id, words))
  const there = (one: Line) => one.meeting.round?.notes.map(({ id }) => id).join()
  await line.until((one) => there(one) === 'b_ben,b_cat,b_dan')
  // Ben only closes the page.
  bens.stop()
  await remove(cat)
  await line.until((one) => there(one) === 'b_ben,b_dan')
  expect((await cat.send('POST', `${path}/private-note`, noteOf(round, 'b_cat', 'Still here'))).status).toBe(404)
  // Dan may only read from now on, and then writes again.
  const role = (as: Role) => ann.send('POST', `${path}/members`, { email: 'guest2@example.com', role: as })
  await role('viewer')
  await line.until((one) => there(one) === 'b_ben')
  await role('editor')
  await line.until((one) => there(one) === 'b_ben,b_dan')
  await ann.send('POST', `${path}/round/${round}/reveal`)
  expect(await labelsOn(ann, path)).toEqual(['Plum', 'Lime'])
  expect(JSON.stringify(line.heard)).not.toContain('Kiwi')
})
test('private notes are still there after a restart, and go along with no copy, export or deleted board', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'private-')),
    file = join(folder, 'boards.db')
  const first = createWhiteboard({ database: file, origin })
  const ann = new Browser(first.app)
  await ann.send('POST', '/api/sign-up', { name: 'Ann Lee', email: 'ann@example.com', password: 'long enough 1' })
  const { id: board } = (await ann.send('POST', '/api/boards', { title: 'Plan' })).body,
    path = `/api/boards/${board}`,
    round = await roundIn({ ann, path })
  await ann.send('POST', `${path}/private-note`, noteOf(round, 'b_ann', 'Pear'))
  first.close()

  const again = new Browser(start(file))
  again.cookie = ann.cookie
  const line = await again.open(board)
  expect(line.meeting.round).toMatchObject({ id: round, byName: 'Ann Lee', notes: [{ whose: 'mine', words: 'Pear' }] })
  const copy = (await again.send('POST', `${path}/duplicate`, { title: 'Copy' })).body.id
  expect(await labelsOn(again, `/api/boards/${copy}`)).toEqual([])
  expect((await again.open(copy)).meeting.round).toBeNull()
  const agent = await agentOf(again)
  expect(JSON.stringify((await agent('POST', `/boards/${board}/file`, { format: 'board' })).body)).not.toContain('Pear')
  // While the board is deleted there is nothing to see or to reveal. Brought back, it goes on.
  await again.send('DELETE', path)
  expect((await again.send('POST', `${path}/round/${round}/reveal`)).status).toBe(404)
  await again.send('POST', `${path}/bring-back`)
  expect((await again.open(board)).meeting.round?.notes).toHaveLength(1)
  expect((await again.send('POST', `${path}/round/${round}/reveal`)).status).toBe(200)
  expect(await labelsOn(again, path)).toEqual(['Pear'])
  rmSync(folder, { recursive: true })
})
test('an agent writes for its person, and changes only what it wrote itself', async () => {
  const here = await room('editor'),
    { ann, board, path, others } = here,
    [ben] = others as [Browser],
    agent = await agentOf(ben, 'Claude')
  const write = (body: object) => agent('POST', `/boards/${board}/private-notes/note`, { x: 0, y: 0, ...body })
  expect((await write({ words: 'Too early' })).body.message).toContain('Start them first')
  const { body: started } = await agent('POST', `/boards/${board}/private-notes`, {})
  expect(started.privateNotes).toMatchObject({ byName: 'Claude for Guest 0', notes: [] })
  await ben.send('POST', `${path}/private-note`, noteOf(started.privateNotes.id, 'b_ben', 'Plum'))
  expect((await write({ id: 'b_ben', words: 'Mine now' })).status).toBe(400)
  expect((await agent('POST', `/boards/${board}/private-notes/note/b_ben/delete`, {})).status).toBe(403)
  const { id } = (await write({ words: 'Fig' })).body
  expect((await write({ id, words: 'Fig tree' })).status).toBe(200)
  const { id: gone } = (await write({ words: 'Not this' })).body
  expect((await agent('POST', `/boards/${board}/private-notes/note/${gone}/delete`, {})).status).toBe(200)
  // Its person reads what it wrote, and others do not.
  const mine = (await ben.open(board)).meeting.round?.notes
  expect(mine?.map((note) => (note.whose === 'mine' ? note.words : ''))).toEqual(['Plum', 'Fig tree'])
  expect((await ann.open(board)).meeting.round?.notes.map(({ whose }) => whose)).toEqual(['theirs', 'theirs'])
  expect((await agent('POST', `/boards/${board}/private-notes/reveal`, {})).body).toEqual({ revision: 1 })
  expect(await labelsOn(ann, path)).toEqual(['Plum', 'Fig tree'])
})
test('there is an end to how many private notes there are and how long they get', async () => {
  const here = await room('editor'),
    { ann, path, others } = here,
    [ben] = others as [Browser]
  const round = await roundIn(here)
  const long = await ann.send('POST', `${path}/private-note`, noteOf(round, 'b_long', 'x'.repeat(2_001)))
  expect([long.status, long.body.message]).toEqual([400, 'A private note holds at most 2000 letters'])
  for (let at = 0; at < 100; at++)
    expect((await ann.send('POST', `${path}/private-note`, noteOf(round, `b_${at}`, `${at}`))).status).toBe(200)
  const more = await ann.send('POST', `${path}/private-note`, noteOf(round, 'b_more', 'One more'))
  expect([more.status, more.body.message]).toEqual([429, expect.stringContaining('100 private notes')])
  // One that is there can still be changed, and somebody else still has room.
  expect((await ann.send('POST', `${path}/private-note`, noteOf(round, 'b_1', 'New'))).status).toBe(200)
  expect((await ben.send('POST', `${path}/private-note`, noteOf(round, 'b_ben', 'Plum'))).status).toBe(200)
})

test('an agent shows everybody a place under its own name, and its own person is asked too', async () => {
  const { ann, others, board, idOf } = await room('viewer', 'viewer')
  const [bob] = others
  if (bob === undefined) throw new Error('No guest')
  const lines = [await ann.open(board), await bob.open(board)],
    agent = await agentOf(ann)
  await agent('POST', `/boards/${board}/edits`, batch(0, box('b_1'), box('b_2', 2_800)))
  const asked = await agent('POST', `/boards/${board}/gather`, { ids: ['b_1', 'b_2'] })
  // The other guest has not opened the board.
  expect(asked).toEqual({ status: 200, body: { people: ['Ann Lee', 'Guest 0'] } })
  for (const line of lines) {
    const { connection, name } = await line.until((one) => one.all('gathered')[0]),
      shown = line.people.find((one) => one.connection === connection)
    expect(name).toBe('Claude for Ann Lee')
    // Whoever goes there sees both frames, whatever the size of their window.
    expect(shown).toMatchObject({ via: 'agent', id: await idOf(ann) })
    expect(viewOf(connection, line.people, { x: 0, y: 0, zoom: 1, width: 1_560, height: 800 })).toMatchObject({
      x: 1_500,
      y: 50,
      zoom: 0.5,
    })
  }
  // When it goes on with its work, those who look on follow the work and do not stay at the old place.
  await agent('POST', `/boards/${board}/edits`, batch(1, box('b_3', 9_000)))
  const later = await lines[0]?.until(({ people }) => people.find(({ here }) => here.chosen?.includes('b_3')))
  expect(later?.here).toEqual({ chosen: ['b_3'], pointer: { x: 9_100, y: 50 } })

  const refusedFor = async (body: object) => (await agent('POST', `/boards/${board}/gather`, body)).body.refused
  expect(await refusedFor({})).toBe('invalid')
  expect(await refusedFor({ ids: ['b_1'], region: { x: 0, y: 0, width: 1, height: 1 } })).toBe('invalid')
  expect(await refusedFor({ ids: ['b_1', 'b_gone'] })).toBe('deleted')
  const small = { region: { x: 5_000, y: 5_000, width: 2, height: 2 } }
  let last = await agent('POST', `/boards/${board}/gather`, small)
  const near = lines[0]?.people.find(({ via }) => via === 'agent')?.connection ?? ''
  expect(viewOf(near, lines[0]?.people ?? [], { x: 0, y: 0, zoom: 1, width: 800, height: 500 })?.zoom).toBe(1)
  for (let tries = 0; tries < 10 && last.status === 200; tries++)
    last = await agent('POST', `/boards/${board}/gather`, small)
  expect(last).toMatchObject({ status: 429, body: { refused: 'too_many' } })
  // An agent that does too much does not take the turn of its person.
  const own = { connection: lines[0]?.me, emoji: '👍', at: { x: 0, y: 0 } }
  expect((await ann.send('POST', `/api/boards/${board}/react`, own)).status).toBe(200)
})

test('people see the reaction of an agent and whose it is, and it is not kept', async () => {
  const { ann, board } = await room()
  const line = await ann.open(board),
    agent = await agentOf(ann)
  const reply = await agent('POST', `/boards/${board}/reaction`, { emoji: '🎉', at: { x: 40, y: 50 } })
  expect(reply.body).toEqual({ people: ['Ann Lee'] })
  const { reacted } = await line.until((one) => one.all('reacted')[0])
  expect(reacted).toMatchObject({ emoji: '🎉', at: { x: 40, y: 50 } })
  expect(line.people.find((one) => one.connection === reacted.connection)).toMatchObject({
    name: 'Claude for Ann Lee',
    here: { pointer: { x: 40, y: 50 } },
  })
  expect((await agent('GET', `/boards/${board}`)).body.revision).toBe(0)
  expect((await agent('POST', `/boards/${board}/reaction`, { emoji: 'no', at: { x: 0, y: 0 } })).status).toBe(400)
})

test('an agent learns who can open the board and who is there, without their addresses', async () => {
  const { ann, others, board, idOf } = await room('commenter', 'viewer')
  const [bob] = others
  if (bob === undefined) throw new Error('No guest')
  await bob.open(board)
  const { body } = await (await agentOf(ann))('GET', `/boards/${board}/people`)
  expect(body.count).toBe(3)
  expect(body.people).toContainEqual({ id: await idOf(ann), name: 'Ann Lee', role: 'owner', isHere: false })
  expect(body.people).toContainEqual({ id: await idOf(bob), name: 'Guest 0', role: 'commenter', isHere: true })
  expect(JSON.stringify(body)).not.toContain('@')
})

test('an agent takes a vote off the board, and nobody can read it any more', async () => {
  const { ann, board } = await room()
  const agent = await agentOf(ann),
    line = await ann.open(board)
  await agent('POST', `/boards/${board}/edits`, batch(0, box('b_1')))
  const vote = (await agent('POST', `/boards/${board}/vote`, { frames: ['b_1'] })).body.vote.id
  await line.until(({ meeting }) => meeting.vote !== null)
  expect((await agent('POST', `/boards/${board}/vote/${vote}/clear`, {})).status).toBe(200)
  await line.until(({ meeting }) => meeting.vote === null)
  expect((await agent('GET', `/boards/${board}/meeting`)).body.vote).toBeNull()
  expect((await agent('POST', `/boards/${board}/vote/${vote}/clear`, {})).body.refused).toBe('deleted')
})
