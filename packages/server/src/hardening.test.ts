import {
  board as boardType,
  Change,
  isRefusal,
  type LiveEvent,
  type RawEdit,
  refuse,
  type StoredEdit,
} from '@agent-whiteboard/engine'
import { afterEach, expect, test } from 'vitest'
import { Boards } from './boards.ts'
import { createWhiteboard } from './index.ts'
import { Line } from './line.ts'
import { Looks } from './looks.ts'
import { type Actor, People } from './people.ts'
import { signedByAnother } from './signed.ts'
import { openStore } from './store.ts'

const origin = 'http://localhost:4400'
const closing: (() => void)[] = []
afterEach(() => {
  for (const close of closing.splice(0)) close()
})
const signOf = { id: 'u_bob', name: 'bob' }
const named = (id: string) => ({
  ...{ id, parent: null, x: 0, y: 0, width: 200, height: 100, label: 'I agree', clip: true, locked: false },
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
    tried = new Set<string>()
  const refused = (edit: string, recorded: unknown) =>
    signedByAnother(reader, [{ edit, version: 1, recorded } as StoredEdit], signOf, 'editor', [])?.refused
  for (const { name } of boardType.edits)
    for (const place of framePlaces(boardType.listed(name)?.stored)) {
      if (name === 'deleteFrame' || place.includes('gone')) continue
      tried.add(name)
      const forged = [
        { ...named('b_new'), noteOwner: 'u_ann' },
        { ...named('b_new'), reactions: [{ emoji: '👍', by: 'u_ann', byName: 'ann' }] },
        { ...named('b_new'), reactions: [{ emoji: '👍', by: 'u_bob', byName: 'ann' }] },
      ]
      for (const frame of forged) expect(refused(name, nested(place, frame)), name).toBe('not_allowed')
      expect(refused(name, nested(place, { ...named('b_new'), noteOwner: 'u_bob' })), name).toBeUndefined()
    }
  expect([...tried]).toEqual(expect.arrayContaining(['addFrame', 'insertFrames', 'addCard', 'convertFrames']))
})
/** A board of ann, and bob who can edit it, without a server around them. */
async function pair(most?: number, upload: () => Uint8Array | undefined = () => undefined) {
  const store = openStore(':memory:'),
    people = new People(store),
    boards = new Boards(store, upload, most)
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
  return { boards, store, id, ann, bob }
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
    this.send('POST', '/api/sign-up', {
      ...{ name, email: `${name}@example.com`, password: 'long enough 1', invite },
    })
  /** Everything a window hears until its line ends or nothing comes for a while. */
  async live(board: string) {
    const stop = new AbortController()
    const reply = await this.#app.request(`/api/boards/${board}/live`, {
      headers: { Cookie: this.cookie },
      signal: stop.signal,
    })
    const reader = (reply.body as ReadableStream<Uint8Array>).getReader()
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

test('without an account nobody can make the server keep or work out much', async () => {
  const { owner, app, bob, board, invite } = await team()
  const long = JSON.stringify({ email: 'a@example.com', password: 'x', more: 'x'.repeat(100_000) })
  for (const path of ['/api/sign-in', '/api/board-files', '/v1/boards', '/mcp'])
    expect((await new Page(app).send('POST', path, long)).status, path).toBe(401)
  expect((await owner.send('POST', '/api/board-files', long)).body.message).toBe('This is not a board file')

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

const noteStyle = {
  preset: 'note',
  fill: '#ffdd66',
  colour: '#102040',
  size: 14,
  bold: false,
  italic: false,
  note: { width: 200, height: 100, owner: 'self' },
}
test('a frame keeps the names that are on it when somebody else changes its kind', async () => {
  const { boards, id, ann, bob } = await pair()
  const edits = [add('b_1'), { edit: 'styleFrame', id: 'b_1', ...noteStyle }],
    thumb = { edit: 'reactToFrame', id: 'b_1', emoji: '👍', on: true }
  expect(
    boards.edit(ann, id, { changeId: 'add-note', says: 'Add', edits: [...edits, thumb], baseRevision: 0 }),
  ).toHaveProperty('revision', 1)
  const { reader } = boards.read(id),
    [note] = reader.frames.values()
  expect(note).toMatchObject({ noteOwner: ann.person.id, reactions: [{ by: ann.person.id }] })
  const converted = (made: object) =>
    signedByAnother(
      reader,
      [{ edit: 'convertFrames', version: 1, recorded: { kind: 'rework', made: [made], gone: [note], moved: [] } }],
      { id: bob.person.id, name: 'bob' },
      'editor',
      [],
    )
  expect(converted({ ...note, label: 'Shape' })).toBeUndefined()
  expect(converted({ ...note, id: 'b_2' })?.refused).toBe('not_allowed')
})

const add = (id: string, more: object = {}): RawEdit => ({
  ...{ edit: 'addFrame', id, x: 0, y: 0, width: 200, height: 100, label: 'Box', clip: true, ...more },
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

test('a changeId used for other edits is refused, and changes saved before they could be compared still count', async () => {
  const { boards, store, id, ann } = await pair()
  const sent = (edits: RawEdit[]) => boards.edit(ann, id, { changeId: 'mine', says: 'Draw', edits, baseRevision: 0 })
  const done = sent([add('b_1', { label: 'One' })])
  expect(done).toHaveProperty('revision', 1)
  expect(sent([add('b_1', { label: 'One' })])).toEqual(done)
  // The same fields in another order are the same edit.
  expect(sent([Object.fromEntries(Object.entries(add('b_1', { label: 'One' })).reverse()) as RawEdit])).toEqual(done)
  const other = sent([add('b_2', { label: 'Two' })])
  expect(isRefusal(other) ? other.message : '').toContain('Give each change an ID of its own')
  expect([...boards.read(id).reader.frames.keys()]).toEqual(['b_1'])

  const { content } = store.one('SELECT content FROM changes WHERE board = ?', id) ?? {}
  store.run(
    'UPDATE changes SET content = ? WHERE board = ?',
    JSON.stringify(Change.parse(JSON.parse(String(content)))),
    id,
  )
  expect(sent([add('b_1', { label: 'One' })])).toEqual(done)
})

test('a board can only grow to a size that the server can still save, and a full one can shrink', async () => {
  const { boards, id, ann } = await pair(10_000)
  let turn = 0
  const edit = (...edits: RawEdit[]) =>
    boards.edit(ann, id, {
      changeId: `change-${++turn}`,
      says: 'Try',
      edits,
      baseRevision: boards.read(id).revision,
    })
  const frames = () => [...boards.read(id).reader.frames.keys()]
  expect(edit(add('b_1', { label: 'x'.repeat(8_000) }))).toHaveProperty('revision', 1)
  expect(edit(add('b_2', { label: 'x'.repeat(8_000) }))).toHaveProperty('refused', 'too_large')
  expect(frames()).toEqual(['b_1'])
  expect(edit({ edit: 'renameFrame', id: 'b_1', label: 'Short' })).toHaveProperty('revision', 2)
  expect(edit(add('b_2', { label: 'x'.repeat(8_000) }))).toHaveProperty('revision', 3)
  expect(frames()).toEqual(['b_1', 'b_2'])
})

test('one change stops as soon as the board is too large, and does not first make a thousand copies', async () => {
  let placed = 0
  const picture = Buffer.concat([
    Buffer.from('89504e470d0a1a0a0000000d494844520000006400000064080200000000000000', 'hex'),
    Buffer.alloc(3_000, 7),
  ])
  const { boards, id, ann } = await pair(20_000, () => {
    placed++
    return picture
  })
  const send = (changeId: string, ...edits: RawEdit[]) =>
    boards.edit(ann, id, { changeId, says: 'Try', edits, baseRevision: boards.read(id).revision })
  const often = (one: RawEdit) => Array.from({ length: 1_000 }, () => one)
  const insert = { edit: 'insertPicture', upload: 'p_1', x: 0, y: 0, width: 100, label: 'Photo' }
  expect(send('one', insert)).toHaveProperty('revision', 1)
  expect(send('many', ...often(insert))).toHaveProperty('refused', 'too_large')
  expect(placed).toBeLessThan(10)
  const [first = ''] = boards.read(id).reader.frames.keys()
  expect(send('copies', ...often({ edit: 'duplicateFrames', ids: [first], x: 0, y: 0 }))).toMatchObject({
    refused: 'too_large',
    message: expect.stringMatching(/^Edit [1-9] of 1000, duplicateFrames: A board holds/),
  })
  expect([...boards.read(id).reader.frames.keys()]).toEqual([first])
})

test('one change does not put one picture after another in the same frame until it is too large to save', async () => {
  const picture = Buffer.concat([
    Buffer.from('89504e470d0a1a0a0000000d494844520000006400000064080200000000000000', 'hex'),
    Buffer.alloc(1_900_000, 7),
  ])
  let placed = 0
  const { boards, id, ann } = await pair(undefined, () => {
    placed++
    return picture
  })
  const send = (changeId: string, ...edits: RawEdit[]) =>
    boards.edit(ann, id, { changeId, says: 'Try', edits, baseRevision: boards.read(id).revision })
  const insert = { edit: 'insertPicture', id: 'b_p', upload: 'p_1', x: 0, y: 0, width: 100, label: 'Photo' }
  expect(send('one', insert)).toHaveProperty('revision', 1)
  const again = Array.from({ length: 300 }, () => ({ edit: 'replacePicture', id: 'b_p', upload: 'p_1' }))
  expect(send('some', ...again.slice(0, 19))).toHaveProperty('revision', 2)
  placed = 0
  expect(send('many', ...again)).toMatchObject({ refused: 'too_large', message: expect.stringContaining('pictures') })
  expect(placed).toBeLessThan(30)
})

test('formulas on one board can only be so much work, however many tables they are in', async () => {
  const { boards, id, ann } = await pair()
  const columns = Array.from({ length: 32 }, (_, at) => ({ id: `c_${at}`, label: `C${at}`, width: 90 })),
    rows = Array.from({ length: 256 }, (_, y) => ({
      ...{ id: `r_${y}`, height: 24 },
      // A few letters are a lot of work: each of these reads thousands of cells, a hundred times.
      cells: columns.map((_, x) => (y === 0 && x < 4 ? `=${Array(100).fill('SUM(A2:AF256)').join('+')}` : 1)),
    }))
  let turn = 0
  const table = (name: string) =>
    boards.edit(ann, id, {
      changeId: `change-${++turn}`,
      says: 'Try',
      edits: [add(name), { edit: 'setBoardTable', id: name, columns, rows }],
      baseRevision: boards.read(id).revision,
    })
  const made = ['b_1', 'b_2', 'b_3', 'b_4'].map(table)
  expect(made[0]).toHaveProperty('revision', 1)
  expect(made.at(-1)).toMatchObject({ refused: 'too_large', message: expect.stringContaining('formulas') })
  // The same in one piece, as a board file is.
  const [frame] = boards.read(id).reader.frames.values()
  const file = JSON.stringify({ version: 1, title: 'File', frames: made.map((_, at) => ({ ...frame, id: `b_${at}` })) })
  expect(boards.create(ann, 'File', new TextEncoder().encode(file))).toHaveProperty('refused', 'too_large')
})

const changeNo = (revision: number) => ({ revision }) as Change
test('no file, copy or earlier version makes a board larger than a board can be, or puts a name on it', async () => {
  const { boards, id, ann, bob } = await pair(10_000)
  const file = (letters: number) =>
    new TextEncoder().encode(
      JSON.stringify({ version: 1, title: 'File', frames: [{ ...named('b_1'), label: 'x'.repeat(letters) }] }),
    )
  expect(boards.create(ann, 'File', file(20_000))).toHaveProperty('refused', 'too_large')
  expect(boards.create(ann, 'File', file(2_000))).toMatch(/^a_/)

  let turn = 0
  const edit = (actor: Actor, ...edits: RawEdit[]) =>
    boards.edit(actor, id, { changeId: `change-${++turn}`, says: 'Try', edits, baseRevision: turn - 1 })
  const frames = (board = id) => [...boards.read(board).reader.frames.values()]
  edit(ann, add('b_1', { label: 'x'.repeat(8_000) }))
  edit(ann, { edit: 'renameFrame', id: 'b_1', label: 'Short' })
  edit(bob, { edit: 'reactToFrame', id: 'b_1', emoji: '👍', on: true })
  edit(bob, { edit: 'reactToFrame', id: 'b_1', emoji: '👍', on: false })
  expect(boards.read(id).revision).toBe(4)
  // Bob has taken his thumb back, and no version gives it back in his name.
  expect(boards.restore(ann, id, { revision: 3, changeId: 'restore-3' })).toHaveProperty('refused', 'invalid')
  const copied = String(boards.duplicate(ann, id, 'Copy', 3))
  expect(frames(copied)).toMatchObject([{ label: 'Short' }])
  expect(frames(copied)[0]).not.toHaveProperty('reactions')

  edit(bob, { edit: 'addComment', at: 'b_1', text: 'y'.repeat(4_000) })
  expect(boards.restore(ann, id, { revision: 1, changeId: 'restore-1' })).toHaveProperty('refused', 'too_large')
  expect(frames()).toMatchObject([{ label: 'Short' }])
})

test('a window that reads slowly or starts far behind keeps no changes waiting in memory', () => {
  let asked = 0
  const line = new Line(0, (after) => {
    asked++
    return after < 500 ? changeNo(after + 1) : undefined
  })
  line.put({ kind: 'joined', connection: 'c_1' })
  for (let revision = 401; revision <= 500; revision++) line.put({ kind: 'changed', change: changeNo(revision) })
  line.put({ kind: 'members', members: [] })
  for (const title of ['Old', 'New']) line.put({ kind: 'board', title, role: 'viewer' })
  expect(asked).toBe(0)
  const heard: LiveEvent[] = []
  for (let event = line.next(); event !== undefined; event = line.next()) heard.push(event)
  expect(heard[0]?.kind).toBe('joined')
  expect(heard.flatMap((event) => (event.kind === 'changed' ? [event.change.revision] : []))).toEqual(
    Array.from({ length: 500 }, (_, i) => i + 1),
  )
  // What else happened does not wait for all of the changes.
  expect(heard.findIndex(({ kind }) => kind === 'members')).toBeLessThan(5)
  // The newest title says how it is now.
  expect(heard.filter(({ kind }) => kind === 'board')).toEqual([{ kind: 'board', title: 'New', role: 'viewer' }])
  asked = 0
  line.put({ kind: 'changed', change: changeNo(501) })
  expect(line.next()).toMatchObject({ kind: 'changed', change: { revision: 501 } })
  expect(asked).toBe(0)
  line.put({ kind: 'changed', change: changeNo(502) })
  line.put({ kind: 'closed', why: 'no_access' })
  expect([line.next(), line.next()]).toEqual([{ kind: 'closed', why: 'no_access' }, undefined])
})

test('a job that waits holds no board, and is refused if its person has lost the board by its turn', async () => {
  const looks = new Looks()
  closing.push(looks.close)
  const fetched: string[] = [],
    board = (name: string) => () => {
      fetched.push(name)
      return boardType.empty('Plan')
    }
  const first = looks.check('u_a', { board: board('first') }),
    second = looks.check('u_b', { board: board('second') }),
    third = looks.check('u_c', { board: () => refuse('not_there', 'There is no such board') }),
    broken = looks.check('u_d', {
      board: () => {
        throw new Error('This board has no snapshot')
      },
    }),
    last = looks.check('u_e', { board: board('last') })
  expect(fetched).toEqual(['first'])
  expect(await first).toHaveProperty('count', 0)
  expect(await second).toHaveProperty('count', 0)
  expect(await third).toMatchObject({ refused: 'not_there' })
  expect(await broken).toMatchObject({ refused: 'unsupported' })
  expect(await last).toHaveProperty('count', 0)
  expect(fetched).toEqual(['first', 'second', 'last'])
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

test('a page that is not ours cannot save a link that runs a program', async () => {
  const { boards, id, bob } = await pair()
  boards.edit(bob, id, { changeId: 'add', says: 'Add', edits: [add('b_1')], baseRevision: 0 })
  const link = (after: string) => {
    const recorded = { kind: 'link', id: 'b_1', before: null, after }
    return boards.change(bob, id, {
      ...{ changeId: `link-${after}`, baseRevision: 1, connection: 'c_bob', says: 'Link' },
      edits: [{ edit: 'linkFrame', version: 1, recorded }] as StoredEdit[],
    })
  }
  for (const address of ['javascript:alert(1)', 'data:text/html,x', 'vbscript:x', 'file:///etc/passwd'])
    expect(link(address), address).toHaveProperty('refused')
  expect(link('https://example.com/')).toHaveProperty('revision', 2)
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
