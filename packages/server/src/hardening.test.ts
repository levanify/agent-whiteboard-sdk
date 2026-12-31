import {
  board as boardType,
  type Change,
  isRefusal,
  type LiveEvent,
  type RawEdit,
  refuse,
  type StoredEdit,
} from '@agent-whiteboard/engine'
import { Effect, Exit, Option, type SchemaAST, Scope, Stream } from 'effect'
import { afterEach, expect, test } from 'vitest'
import { agentFor, crew, said } from './crew.ts'
import { Looks } from './looks.testing.ts'
import { opened, openedBoards } from './opened.testing.ts'
import type { Actor } from './rules/people.ts'
import { signedByAnother } from './rules/signed.ts'
import { makeLine } from './services/line.ts'

const origin = 'http://localhost:4400'
const closing: (() => unknown)[] = []
afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close()
})
const signOf = { id: 'u_bob', name: 'bob' }
const named = (id: string) => ({
  ...{ id, parent: null, x: 0, y: 0, width: 200, height: 100, label: 'I agree', clip: true, locked: false },
})
/** Where the stored form of an edit holds whole frames, such as ["made", "0"]. */
function framePlaces(
  type: SchemaAST.AST | undefined,
  at: readonly string[] = [],
  above: readonly unknown[] = [],
): readonly string[][] {
  if (type === undefined || above.includes(type)) return []
  const within = (part: SchemaAST.AST, name?: string) =>
    framePlaces(part, name === undefined ? at : [...at, name], [...above, type])
  if (type.encoding !== undefined) return type.encoding.flatMap(({ to }) => within(to))
  if (type._tag === 'Objects') {
    const fields = type.propertySignatures.map((field) => [String(field.name), field.type] as const)
    if (fields.some(([name]) => name === 'noteOwner')) return [[...at]]
    return fields.flatMap(([name, part]) => within(part, name))
  }
  if (type._tag === 'Arrays') return type.elements.length > 0 ? [] : type.rest.flatMap((part) => within(part, '0'))
  return type._tag === 'Union' ? type.types.flatMap((part) => within(part)) : []
}
const nested = (names: readonly string[], value: unknown): unknown =>
  names.reduceRight((inner, name) => (name === '0' ? [inner] : { [name]: inner }), value)

test('no edit that holds whole frames can sign them with the name of somebody else', async () => {
  const { boards, id } = await pair(),
    { reader } = await boards.read(id),
    tried = new Set<string>()
  const refused = (edit: string, recorded: unknown) =>
    signedByAnother(reader, [{ edit, version: 1, recorded } as StoredEdit], signOf, 'editor', [])?.refused
  for (const { name } of boardType.edits)
    for (const place of framePlaces(boardType.listed(name)?.stored.ast)) {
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
const staff = crew(origin)
/** A board of ann, and bob who can edit it, without a server around them. */
async function pair(most?: number, upload: () => Uint8Array | undefined = () => undefined) {
  const { db, crowd, boards, signUp, ann, id, close } = await openedBoards(staff, { most, upload })
  closing.push(close)
  const bob = await signUp('bob')
  await boards.share(id, { principal: `member:${staff.home}:${bob.person.id}`, role: 'editor' }, () => undefined)
  await crowd.load(id)
  return { boards, db, id, ann, bob }
}

class Page {
  readonly #app: Awaited<ReturnType<typeof opened>>['app']
  readonly who: ReturnType<typeof staff.join>
  constructor(app: Awaited<ReturnType<typeof opened>>['app'], name: string) {
    this.#app = app
    this.who = staff.join(name)
  }
  async send(method: string, path: string, body?: unknown, key?: string) {
    const reply = await this.#app.request(path, {
      method,
      headers: {
        ...(key === undefined ? { Cookie: this.who.cookie, Origin: origin } : { Authorization: `Bearer ${key}` }),
        'Content-Type': 'application/json',
      },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    })
    return { status: reply.status, body: await said(reply) }
  }
  /** Everything a window hears until its line ends or nothing comes for a while. */
  async live(board: string) {
    const stop = new AbortController()
    const reply = await this.#app.request(`/api/boards/${board}/live`, {
      headers: { Cookie: this.who.cookie },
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
  const { app, close } = await opened({ origin, people: staff.people })
  closing.push(close)
  const owner = new Page(app, 'ann')
  const board = async () => (await owner.send('POST', '/api/boards', { title: 'Plan' })).body.id as string
  return { app, owner, board }
}

test('whoever is not signed in cannot make the server read much', async () => {
  const { owner, app } = await team()
  const long = JSON.stringify({ more: 'x'.repeat(100_000) })
  for (const path of ['/api/board-files', '/v1/boards', '/mcp'])
    expect((await app.request(path, { method: 'POST', headers: { Origin: origin }, body: long })).status, path).toBe(
      401,
    )
  const headers = { Origin: origin, 'Content-Length': String(long.length) }
  expect((await app.request('/access/signin', { method: 'POST', headers, body: long })).status).toBe(413)
  expect((await owner.send('POST', '/api/board-files', long)).body.message).toBe('This is not a board file')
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
    await boards.edit(ann, id, { changeId: 'add-note', says: 'Add', edits: [...edits, thumb], baseRevision: 0 }),
  ).toHaveProperty('revision', 1)
  const { reader } = await boards.read(id),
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
  await boards.edit(ann, id, { changeId: 'add-frame', says: 'Add', edits: [add('b_1')], baseRevision: 0 })
  expect(await move(ann, 0, 'c_ann', 1)).toHaveProperty('revision', 2)
  expect(await move(ann, 10, 'c_ann', 1)).toHaveProperty('revision', 3)
  expect(await move(bob, 20, 'c_ann', 1)).toHaveProperty('refused', 'changed_since')
  expect(await move(bob, 20, 'c_ann', 3)).toHaveProperty('revision', 4)
})

test('a changeId used for other edits is refused, and changes saved before they could be compared still count', async () => {
  const { boards, db, id, ann } = await pair()
  const sent = (edits: RawEdit[]) => boards.edit(ann, id, { changeId: 'mine', says: 'Draw', edits, baseRevision: 0 })
  const done = await sent([add('b_1', { label: 'One' })])
  expect(done).toHaveProperty('revision', 1)
  expect(await sent([add('b_1', { label: 'One' })])).toEqual(done)
  // The same fields in another order are the same edit.
  expect(await sent([Object.fromEntries(Object.entries(add('b_1', { label: 'One' })).reverse()) as RawEdit])).toEqual(
    done,
  )
  const other = await sent([add('b_2', { label: 'Two' })])
  expect(isRefusal(other) ? other.message : '').toContain('Give each change an ID of its own')
  expect([...(await boards.read(id)).reader.frames.keys()]).toEqual(['b_1'])

  const { about } = (await db.one<{ about: string }>('SELECT about FROM changes WHERE board = $1', [id])) ?? {},
    { asked, ...before } = JSON.parse(String(about))
  expect(asked).toMatch(/^[\w-]{43}$/)
  await db.run('UPDATE changes SET about = $1 WHERE board = $2', [JSON.stringify(before), id])
  expect(await sent([add('b_1', { label: 'One' })])).toEqual(done)
})

test('a board can only grow to a size that the server can still save, and a full one can shrink', async () => {
  const { boards, id, ann } = await pair(10_000)
  let turn = 0
  const edit = async (...edits: RawEdit[]) =>
    boards.edit(ann, id, {
      changeId: `change-${++turn}`,
      says: 'Try',
      edits,
      baseRevision: (await boards.read(id)).revision,
    })
  const frames = async () => [...(await boards.read(id)).reader.frames.keys()]
  expect(await edit(add('b_1', { label: 'x'.repeat(8_000) }))).toHaveProperty('revision', 1)
  expect(await edit(add('b_2', { label: 'x'.repeat(8_000) }))).toHaveProperty('refused', 'too_large')
  expect(await frames()).toEqual(['b_1'])
  expect(await edit({ edit: 'renameFrame', id: 'b_1', label: 'Short' })).toHaveProperty('revision', 2)
  expect(await edit(add('b_2', { label: 'x'.repeat(8_000) }))).toHaveProperty('revision', 3)
  expect(await frames()).toEqual(['b_1', 'b_2'])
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
  const send = async (changeId: string, ...edits: RawEdit[]) =>
    boards.edit(ann, id, { changeId, says: 'Try', edits, baseRevision: (await boards.read(id)).revision })
  const often = (one: RawEdit) => Array.from({ length: 1_000 }, () => one)
  const insert = { edit: 'insertPicture', upload: 'p_1', x: 0, y: 0, width: 100, label: 'Photo' }
  expect(await send('one', insert)).toHaveProperty('revision', 1)
  expect(await send('many', ...often(insert))).toHaveProperty('refused', 'too_large')
  expect(placed).toBeLessThan(10)
  const [first = ''] = (await boards.read(id)).reader.frames.keys()
  expect(await send('copies', ...often({ edit: 'duplicateFrames', ids: [first], x: 0, y: 0 }))).toMatchObject({
    refused: 'too_large',
    message: expect.stringMatching(/^Edit [1-9] of 1000, duplicateFrames: A board holds/),
  })
  expect([...(await boards.read(id)).reader.frames.keys()]).toEqual([first])
})

test('one change does not put one picture after another in the same frame until it is too large to save', {
  timeout: 60_000,
}, async () => {
  const picture = Buffer.concat([
    Buffer.from('89504e470d0a1a0a0000000d494844520000006400000064080200000000000000', 'hex'),
    Buffer.alloc(1_900_000, 7),
  ])
  let placed = 0
  const { boards, id, ann } = await pair(undefined, () => {
    placed++
    return picture
  })
  const send = async (changeId: string, ...edits: RawEdit[]) =>
    boards.edit(ann, id, { changeId, says: 'Try', edits, baseRevision: (await boards.read(id)).revision })
  const insert = { edit: 'insertPicture', id: 'b_p', upload: 'p_1', x: 0, y: 0, width: 100, label: 'Photo' }
  expect(await send('one', insert)).toHaveProperty('revision', 1)
  const again = Array.from({ length: 300 }, () => ({ edit: 'replacePicture', id: 'b_p', upload: 'p_1' }))
  expect(await send('some', ...again.slice(0, 19))).toHaveProperty('revision', 2)
  placed = 0
  expect(await send('many', ...again)).toMatchObject({
    refused: 'too_large',
    message: expect.stringContaining('pictures'),
  })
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
  const table = async (name: string) =>
    boards.edit(ann, id, {
      changeId: `change-${++turn}`,
      says: 'Try',
      edits: [add(name), { edit: 'setBoardTable', id: name, columns, rows }],
      baseRevision: (await boards.read(id)).revision,
    })
  const made: unknown[] = []
  for (const name of ['b_1', 'b_2', 'b_3', 'b_4']) made.push(await table(name))
  expect(made[0]).toHaveProperty('revision', 1)
  expect(made.at(-1)).toMatchObject({ refused: 'too_large', message: expect.stringContaining('formulas') })
  // The same in one piece, as a board file is.
  const [frame] = (await boards.read(id)).reader.frames.values()
  const file = JSON.stringify({ version: 1, title: 'File', frames: made.map((_, at) => ({ ...frame, id: `b_${at}` })) })
  expect(await boards.create(ann, 'File', { snapshot: new TextEncoder().encode(file) })).toHaveProperty(
    'refused',
    'too_large',
  )
})

const changeNo = (revision: number) => ({ revision }) as Change
test('no file, copy or earlier version makes a board larger than a board can be, or puts a name on it', async () => {
  const { boards, id, ann, bob } = await pair(10_000)
  const file = (letters: number) =>
    new TextEncoder().encode(
      JSON.stringify({ version: 1, title: 'File', frames: [{ ...named('b_1'), label: 'x'.repeat(letters) }] }),
    )
  expect(await boards.create(ann, 'File', { snapshot: file(20_000) })).toHaveProperty('refused', 'too_large')
  expect(await boards.create(ann, 'File', { snapshot: file(2_000) })).toMatch(/^a_/)

  let turn = 0
  const edit = async (actor: Actor, ...edits: RawEdit[]) =>
    boards.edit(actor, id, { changeId: `change-${++turn}`, says: 'Try', edits, baseRevision: turn - 1 })
  const frames = async (board = id) => [...(await boards.read(board)).reader.frames.values()]
  await edit(ann, add('b_1', { label: 'x'.repeat(8_000) }))
  await edit(ann, { edit: 'renameFrame', id: 'b_1', label: 'Short' })
  await edit(bob, { edit: 'reactToFrame', id: 'b_1', emoji: '👍', on: true })
  await edit(bob, { edit: 'reactToFrame', id: 'b_1', emoji: '👍', on: false })
  expect((await boards.read(id)).revision).toBe(4)
  // Bob has taken his thumb back, and no version gives it back in his name.
  expect(await boards.restore(ann, id, { revision: 3, changeId: 'restore-3' })).toHaveProperty('refused', 'invalid')
  const copied = String(await boards.duplicate(ann, id, 'Copy', 3))
  expect(await frames(copied)).toMatchObject([{ label: 'Short' }])
  expect((await frames(copied))[0]).not.toHaveProperty('reactions')

  await edit(bob, { edit: 'addComment', at: 'b_1', text: 'y'.repeat(4_000) })
  expect(await boards.restore(ann, id, { revision: 1, changeId: 'restore-1' })).toHaveProperty('refused', 'too_large')
  expect(await frames()).toMatchObject([{ label: 'Short' }])
})

/** Reads a line event by event, and gives nothing if none comes. */
async function readLine(changeAfter: (after: number) => Change | undefined) {
  const { put, events } = makeLine(0, (after) => Effect.sync(() => changeAfter(after))),
    scope = Scope.makeUnsafe(),
    pull = await Effect.runPromise(Scope.provide(Stream.toPull(events), scope))
  closing.push(() => Effect.runPromise(Scope.close(scope, Exit.void)))
  const next = async (patience: number): Promise<LiveEvent | undefined> => {
    const came = await Effect.runPromiseExit(Effect.timeoutOption(pull, patience + 1))
    return Exit.isSuccess(came) ? Option.getOrUndefined(came.value)?.[0] : undefined
  }
  return { put, next }
}
test('a window that reads slowly or starts far behind keeps no changes waiting in memory', async () => {
  let asked = 0
  const line = await readLine((after) => {
    asked++
    return after < 500 ? changeNo(after + 1) : undefined
  })
  line.put({ kind: 'joined', connection: 'c_1' })
  for (let revision = 401; revision <= 500; revision++) line.put({ kind: 'changed', change: changeNo(revision) })
  line.put({ kind: 'members', members: [] })
  for (const title of ['Old', 'New']) line.put({ kind: 'board', title, role: 'viewer' })
  expect(asked).toBe(0)
  const heard: LiveEvent[] = []
  for (let event = await line.next(0); event !== undefined; event = await line.next(0)) heard.push(event)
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
  expect(await line.next(0)).toMatchObject({ kind: 'changed', change: { revision: 501 } })
  expect(asked).toBe(0)
  line.put({ kind: 'changed', change: changeNo(502) })
  line.put({ kind: 'closed', why: 'no_access' })
  expect([await line.next(0), await line.next(0)]).toEqual([{ kind: 'closed', why: 'no_access' }, undefined])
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
    const key = staff.people.allow(owner.who.id, { scopes: edits ? ['read', 'write'] : ['read'] })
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
  await boards.edit(ann, id, { changeId: 'add-note', says: 'Add', edits, baseRevision: 0 })
  const [item] = (await boards.read(id)).reader.frames.values()
  expect(item).toMatchObject({ noteOwner: ann.person.id })
  const change = await boards.change(bob, id, {
    ...{ changeId: 'delete-note', baseRevision: 1, connection: 'c_bob', says: 'Delete' },
    edits: [{ edit: 'deleteFrame', version: 1, recorded: { kind: 'remove', item } }] as StoredEdit[],
  })
  expect(change).toHaveProperty('revision', 2)
})

test('a page that is not ours cannot save a link that runs a program', async () => {
  const { boards, id, bob } = await pair()
  await boards.edit(bob, id, { changeId: 'add', says: 'Add', edits: [add('b_1')], baseRevision: 0 })
  const link = (after: string) => {
    const recorded = { kind: 'link', id: 'b_1', before: null, after }
    return boards.change(bob, id, {
      ...{ changeId: `link-${after}`, baseRevision: 1, connection: 'c_bob', says: 'Link' },
      edits: [{ edit: 'linkFrame', version: 1, recorded }] as StoredEdit[],
    })
  }
  for (const address of ['javascript:alert(1)', 'data:text/html,x', 'vbscript:x', 'file:///etc/passwd'])
    expect(await link(address), address).toHaveProperty('refused')
  expect(await link('https://example.com/')).toHaveProperty('revision', 2)
})

test('an agent cannot sign a frame with the name of somebody else either', async () => {
  const { boards, id, ann } = await pair(),
    agent = agentFor(ann)
  for (const { name } of boardType.edits) {
    const example = boardType.listed(name)?.example,
      signed = Object.assign({ edit: name }, example, { noteOwner: 'u_bob' }) as RawEdit
    await boards.edit(agent, id, { changeId: `sign-${name}`, says: 'Try', edits: [signed], baseRevision: 0 })
  }
  await boards.edit(agent, id, {
    changeId: 'add-frame',
    says: 'Add',
    edits: [add('b_1', { noteOwner: 'u_bob' })],
    baseRevision: 0,
  })
  expect(
    [...(await boards.read(id)).reader.frames.values()].filter(({ noteOwner }) => noteOwner !== undefined),
  ).toEqual([])
})

test('somebody who has signed out hears nothing more, however busy the board is', async () => {
  const { app, owner, board } = await team(),
    plan = await board(),
    key = staff.people.allow(owner.who.id)
  const hear = await owner.live(plan)
  await hear()
  await app.request('/access/signout', { method: 'POST', headers: { Cookie: owner.who.cookie, Origin: origin } })
  const edits = [add('b_1', { label: 'Secret' })]
  const sent = await owner.send('POST', `/v1/boards/${plan}/edits`, { says: 'Add', edits, revision: 0 }, key)
  expect(sent.body).toMatchObject({ revision: 1 })
  const heard = await hear()
  expect(heard.text).not.toContain('Secret')
  expect(heard.ended).toBe(true)
})
