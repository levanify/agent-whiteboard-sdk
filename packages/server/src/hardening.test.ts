import {
  board as boardType,
  type Change,
  isRefusal,
  type LiveEvent,
  type RawEdit,
  type StoredEdit,
} from '@agent-whiteboard/engine'
import { afterEach, expect, test } from 'vitest'
import { Boards } from './boards.ts'
import { createWhiteboard } from './index.ts'
import { Line } from './line.ts'
import { type Actor, People } from './people.ts'
import { signedByAnother } from './signed.ts'
import { openStore } from './store.ts'

const origin = 'http://localhost:4400'
const closing: (() => void)[] = []
afterEach(() => {
  for (const close of closing.splice(0)) close()
})

/** A board of ann, and bob who can edit it, without a server around them. */
async function pair(most?: number) {
  const store = openStore(':memory:'),
    people = new People(store),
    boards = new Boards(store, () => undefined, most)
  closing.push(store.close)
  const signUp = async (name: string, invite?: string): Promise<Actor> => {
    const token = await people.signUp(name, `${name}@example.com`, 'long enough 1', invite),
      actor = isRefusal(token) ? undefined : people.bySession(token)
    if (actor === undefined) throw new Error('Nobody has signed up')
    return actor
  }
  const ann = await signUp('ann'),
    id = String(boards.create(ann, 'Plan')),
    bob = await signUp('bob', people.invite('bob@example.com', id, 'editor'))
  return { boards, id, ann, bob }
}
class Page {
  readonly #app: ReturnType<typeof createWhiteboard>['app']
  cookie = ''
  constructor(app: ReturnType<typeof createWhiteboard>['app']) {
    this.#app = app
  }
  async send(method: string, path: string, body?: unknown, key?: string) {
    const reply = await this.#app.request(path, {
      method,
      headers: {
        ...(key === undefined ? { Cookie: this.cookie, Origin: origin } : { Authorization: `Bearer ${key}` }),
        'Content-Type': 'application/json',
      },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    })
    this.cookie = reply.headers.get('Set-Cookie')?.split(';')[0] ?? this.cookie
    // biome-ignore lint/suspicious/noExplicitAny: each test looks at the part it asked for
    return { status: reply.status, body: (await reply.json()) as any }
  }
  readonly signUp = (name: string, invite?: string) =>
    this.send('POST', '/api/sign-up', { name, email: `${name}@example.com`, password: 'long enough 1', invite })
  /** Everything a window hears until its line ends or nothing comes for a while. */
  async live(board: string) {
    const stop = new AbortController()
    const reply = await this.#app.request(`/api/boards/${board}/live`, {
      headers: { Cookie: this.cookie },
      signal: stop.signal,
    })
    const reader = reply.body!.getReader()
    closing.push(() => {
      stop.abort()
      void reader.cancel().catch(() => undefined)
    })
    let coming = reader.read()
    return async (quiet = 300): Promise<{ readonly text: string; readonly ended: boolean }> => {
      let text = ''
      for (;;) {
        const next = await Promise.race([
          coming,
          new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), quiet)),
        ])
        if (next === undefined) return { text, ended: false }
        if (next.done) return { text, ended: true }
        coming = reader.read()
        text += new TextDecoder().decode(next.value)
      }
    }
  }
}
async function team() {
  const { app, close } = createWhiteboard({ database: ':memory:', origin })
  closing.push(close)
  const owner = new Page(app),
    bob = new Page(app)
  await owner.signUp('ann')
  const board = async () => (await owner.send('POST', '/api/boards', { title: 'Plan' })).body.id as string
  const invite = async (id: string, role: string) =>
    new URL(
      (await owner.send('POST', `/api/boards/${id}/members`, { email: 'bob@example.com', role })).body.invite,
    ).searchParams.get('invite') ?? ''
  return { app, owner, bob, board, invite }
}
const add = (id: string, more: object = {}): RawEdit => ({
  ...{ edit: 'addFrame', id, x: 0, y: 0, width: 200, height: 100, label: 'Box', clip: true, ...more },
})

test('a link that was sent earlier lets nobody back in who was taken off the board', async () => {
  const { owner, bob, board, invite } = await team(),
    plan = await board(),
    unused = await invite(plan, 'owner')
  await bob.signUp('bob', await invite(await board(), 'viewer'))
  await owner.send('POST', `/api/boards/${plan}/members`, { email: 'bob@example.com', role: 'viewer' })
  const { id } = (await bob.send('GET', '/api/me')).body.person
  expect((await owner.send('DELETE', `/api/boards/${plan}/members/${id}`)).status).toBe(200)
  expect((await bob.send('POST', '/api/invites/accept', { invite: unused })).status).toBe(404)
  expect((await bob.send('GET', `/api/boards/${plan}`)).status).toBe(404)
})

test('somebody who has signed out hears nothing more, however busy the board is', async () => {
  const { owner, board } = await team(),
    plan = await board(),
    { key } = (await owner.send('POST', '/api/keys', { name: 'Claude', edits: true })).body
  const hear = await owner.live(plan)
  await hear()
  await owner.send('POST', '/api/sign-out')
  const edits = [add('b_1', { label: 'Secret' })]
  const sent = await owner.send('POST', `/v1/boards/${plan}/edits`, { says: 'Add', edits, revision: 0 }, key)
  expect(sent.body).toMatchObject({ revision: 1 })
  const heard = await hear()
  expect(heard.text).not.toContain('Secret')
  expect(heard.ended).toBe(true)
})

/** Where the stored form of an edit holds whole frames, such as ["made", "0"]. */
// biome-ignore lint/suspicious/noExplicitAny: zod has no public type for what a schema is made of
function framePlaces(shape: any, at: readonly string[] = [], above: readonly unknown[] = []): readonly string[][] {
  const def = shape?._zod?.def
  if (def === undefined || above.includes(shape)) return []
  const within = (part: unknown, name?: string) =>
    framePlaces(part, name === undefined ? at : [...at, name], [...above, shape])
  if (def.type === 'object') {
    if ('noteOwner' in def.shape) return [[...at]]
    return Object.entries(def.shape).flatMap(([name, part]) => within(part, name))
  }
  if (def.type === 'array') return within(def.element, '0')
  if (def.type === 'union') return def.options.flatMap((part: unknown) => within(part))
  if (def.type === 'pipe') return within(def.in)
  return within(def.innerType)
}
const nested = (names: readonly string[], value: unknown): unknown =>
  names.reduceRight((inner, name) => (name === '0' ? [inner] : { [name]: inner }), value)

test('no edit that holds whole frames can sign them with the name of somebody else', async () => {
  const { boards, id } = await pair(),
    { reader } = boards.read(id),
    frame = { ...{ id: 'b_new', parent: null, x: 0, y: 0, width: 200, height: 100, label: 'I agree' } },
    tried: string[] = [],
    forged: string[] = []
  for (const { name } of boardType.edits)
    for (const place of framePlaces(boardType.listed(name)?.stored)) {
      if (name === 'deleteFrame') continue
      const refused = (noteOwner: string) =>
        signedByAnother(
          reader,
          [{ edit: name, version: 1, recorded: nested(place, { ...frame, noteOwner }) } as StoredEdit],
          { id: 'u_bob', name: 'bob' },
          'editor',
        )?.refused
      tried.push(name)
      if (refused('u_ann') !== 'not_allowed') forged.push(`${name}: ${place.join('/')}`)
      expect(refused('u_bob'), name).toBeUndefined()
    }
  expect(tried).toContain('addFrame')
  expect(forged).toEqual([])
})

test('the name of the window of somebody else does not make their changes your own', async () => {
  const { boards, id, ann, bob } = await pair()
  const recorded = (x: number) => ({
    ...{ kind: 'position', id: 'b_1', before: { parent: null, x, y: 0 }, after: { parent: null, x: x + 10, y: 0 } },
  })
  const move = (actor: Actor, x: number, connection: string, baseRevision: number) =>
    boards.change(actor, id, {
      ...{ changeId: `move-${x}-${connection}`, baseRevision, connection, says: 'Move' },
      edits: [{ edit: 'moveFrame', version: 1, recorded: recorded(x) }] as StoredEdit[],
    })
  boards.edit(ann, id, { changeId: 'add-frame', says: 'Add', edits: [add('b_1')], baseRevision: 0 })
  expect(move(ann, 0, 'c_ann', 1)).toHaveProperty('revision', 2)
  expect(move(ann, 10, 'c_ann', 1)).toHaveProperty('revision', 3)
  expect(move(bob, 20, 'c_ann', 1)).toHaveProperty('refused', 'changed_since')
  expect(move(bob, 20, 'c_ann', 3)).toHaveProperty('revision', 4)
})

test('a board can only grow to a size that the server can still save, and a full one can shrink', async () => {
  const { boards, id, ann } = await pair(10_000)
  let turn = 0
  const edit = (...edits: RawEdit[]) =>
    boards.edit(ann, id, { changeId: `change-${++turn}`, says: 'Try', edits, baseRevision: turn - 1 })
  const frames = () => [...boards.read(id).reader.frames.keys()]
  expect(edit(add('b_1', { label: 'x'.repeat(8_000) }))).toHaveProperty('revision', 1)
  expect(edit(add('b_2', { label: 'x'.repeat(8_000) }))).toHaveProperty('refused', 'too_large')
  expect(frames()).toEqual(['b_1'])
  expect(edit({ edit: 'renameFrame', id: 'b_1', label: 'Short' })).toHaveProperty('revision', 2)
  expect(edit(add('b_2', { label: 'x'.repeat(8_000) }))).toHaveProperty('revision', 3)
  expect(frames()).toEqual(['b_1', 'b_2'])
})

test('a key for reading only cannot leave pictures on the server', async () => {
  const { owner } = await team()
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  const upload = async (edits: boolean) => {
    const { key } = (await owner.send('POST', '/api/keys', { name: 'Claude', edits })).body
    return (await owner.send('POST', '/v1/uploads', { data: png }, key)).status
  }
  expect(await upload(true)).toBe(200)
  expect(await upload(false)).toBe(403)
})

test('without an account nobody can make the server keep or work out much', async () => {
  const { app, owner, bob, board, invite } = await team()
  const long = JSON.stringify({ title: 'Plan', more: 'x'.repeat(100_000) })
  for (const path of ['/api/sign-in', '/v1/boards', '/mcp'])
    expect((await new Page(app).send('POST', path, long)).status, path).toBe(401)
  expect((await owner.send('POST', '/api/boards', long)).status).toBe(200)

  const link = await invite(await board(), 'viewer')
  const timed = async (work: () => Promise<unknown>) => {
    const start = performance.now()
    await work()
    return performance.now() - start
  }
  const one = await timed(() => bob.signUp('bob', link)),
    forty = await timed(() => Promise.all(Array.from({ length: 40 }, (_, i) => new Page(app).signUp(`eve${i}`))))
  // Each hash of a password takes most of the time of a sign-up. Forty of them would take ten times as long.
  expect(forty).toBeLessThan(one * 4)
})

const changeNo = (revision: number) => ({ revision }) as Change
test('a window that reads slowly or starts far behind keeps little waiting in memory', () => {
  let asked = 0
  const line = new Line(0, (after) => {
    asked++
    return after < 500 ? changeNo(after + 1) : undefined
  })
  line.put({ kind: 'board', title: 'Old', role: 'viewer' })
  for (let revision = 401; revision <= 500; revision++) {
    line.put({ kind: 'changed', change: changeNo(revision) })
    line.put({ kind: 'people', people: [] })
  }
  line.put({ kind: 'board', title: 'New', role: 'viewer' })
  expect(asked).toBe(0)
  const heard: LiveEvent[] = []
  for (let event = line.next(); event !== undefined; event = line.next()) heard.push(event)
  expect(heard.flatMap((event) => (event.kind === 'changed' ? [event.change.revision] : []))).toEqual(
    Array.from({ length: 500 }, (_, i) => i + 1),
  )
  // What else happened is told once, and does not wait for all of the changes.
  expect(heard.slice(0, 4).filter(({ kind }) => kind !== 'changed')).toEqual([
    { kind: 'people', people: [] },
    { kind: 'board', title: 'New', role: 'viewer' },
  ])
  expect(heard).toHaveLength(502)
  line.put({ kind: 'changed', change: changeNo(501) })
  line.put({ kind: 'closed', why: 'no_access' })
  expect([line.next(), line.next()]).toEqual([{ kind: 'closed', why: 'no_access' }, undefined])
})

test('an editor can delete a note of somebody else', async () => {
  const { boards, id, ann, bob } = await pair()
  const note = { width: 200, height: 100, owner: 'self' },
    look = { preset: 'note', fill: '#ffdd66', colour: '#102040', size: 14, bold: false, italic: false, note }
  const edits = [add('b_1'), { edit: 'styleFrame', id: 'b_1', ...look }]
  boards.edit(ann, id, { changeId: 'add-note', says: 'Add', edits, baseRevision: 0 })
  const [item] = boards.read(id).reader.frames.values()
  expect(item).toMatchObject({ noteOwner: ann.person.id })
  const change = boards.change(bob, id, {
    ...{ changeId: 'delete-note', baseRevision: 1, connection: 'c_bob', says: 'Delete' },
    edits: [{ edit: 'deleteFrame', version: 1, recorded: { kind: 'remove', item } }] as StoredEdit[],
  })
  expect(change).toHaveProperty('revision', 2)
})

test('an agent cannot sign a frame with the name of somebody else either', async () => {
  const { boards, id, ann } = await pair(),
    agent: Actor = { ...ann, via: 'agent' }
  for (const { name } of boardType.edits) {
    const example = boardType.listed(name)?.example,
      signed = Object.assign({ edit: name }, example, { noteOwner: 'u_bob' }) as RawEdit
    boards.edit(agent, id, { changeId: `sign-${name}`, says: 'Try', edits: [signed], baseRevision: 0 })
  }
  boards.edit(agent, id, {
    changeId: 'add-frame',
    says: 'Add',
    edits: [add('b_1', { noteOwner: 'u_bob' })],
    baseRevision: 0,
  })
  expect([...boards.read(id).reader.frames.values()].filter(({ noteOwner }) => noteOwner !== undefined)).toEqual([])
})
