import { openFiles } from '@agent-kit/database'
import { board as boardType, type Change, isRefusal, type RawEdit, type Refusal } from '@agent-whiteboard/engine'
import { afterEach, expect, test, vi } from 'vitest'
import { crew } from './crew.ts'
import { Meetings } from './meetings.ts'
import { openedBoards } from './opened.testing.ts'
import { atEachMoment, gate, type Moment, Stopped, startBucket, stoppable } from './stopped.testing.ts'

// A machine that does much else at the same time can be many times slower.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 })

/**
 * A program that stops in the middle, and one that starts on the same data. The first one is asked again too, because
 * it may only have lost its connection.
 */
const staff = crew('http://localhost:4400')
const closing: (() => unknown)[] = []
afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close()
})
type Opened = Awaited<ReturnType<typeof openedBoards>>
async function start() {
  const all = await openedBoards(staff)
  closing.push(all.close)
  const programOn = (db = all.db, files = all.files) => {
    const boards = all.boardsOn(db, files)
    return { boards, meetings: new Meetings(db, boards) }
  }
  return { ...all, programOn }
}
type Program = ReturnType<Awaited<ReturnType<typeof start>>['programOn']>

const box = (id: string, x = 0): RawEdit => ({ edit: 'addFrame', id, x, y: 0, width: 80, height: 60, label: id })
const inOrder = (count: number) => Array.from({ length: count }, (_, at) => at + 1)
const stateOf = async ({ boards }: Program, id: string) => {
  const { revision, snapshot } = await boards.read(id)
  return { revision, contents: Buffer.from(snapshot()).toString() }
}
const saved = (made: Change | Refusal): Change => {
  if (isRefusal(made)) throw new Error(made.message)
  return made
}
/** What the database says happened to a board, and that there is no gap in it. */
async function changesOf({ db }: Opened, id: string): Promise<number> {
  const rows = await db.all<{ revision: number }>('SELECT revision FROM changes WHERE board = $1 ORDER BY revision', [
      id,
    ]),
    outcomes = await db.all<{ revision: number }>(
      'SELECT revision FROM board_outcomes WHERE board = $1 ORDER BY revision',
      [id],
    ),
    at = await db.one<{ revision: number }>('SELECT revision FROM boards WHERE id = $1', [id])
  expect(rows.map(({ revision }) => revision)).toEqual(inOrder(rows.length))
  expect(outcomes).toEqual(rows)
  expect(at?.revision).toBe(rows.length)
  return rows.length
}

type Send = (program: Program) => Promise<Change | Refusal | undefined>
/** Each of these changes the board once. The first part has happened before the program stops. */
const works: Readonly<Record<string, (all: Opened, program: Program, id: string) => Promise<Send>>> = {
  'an edit': async ({ ann }, _program, id) => {
    const sent = { changeId: 'edit', says: 'Add', edits: [box('b_two', 100)], baseRevision: 1 }
    return ({ boards }) => boards.edit(ann, id, sent)
  },
  'an undo': async ({ ann }, { boards }, id) => {
    const sent = { changeId: 'move', says: 'Move', edits: [{ edit: 'moveFrame', id: 'b_one', x: 9, y: 9 }] },
      moved = saved(await boards.edit(ann, id, { ...sent, baseRevision: 1 }))
    return (program) => program.boards.undo(ann, id, { changeId: 'undo', connection: 'c', undoes: moved.id })
  },
  'a version that is brought back': async ({ ann }, { boards }, id) => {
    await boards.edit(ann, id, { changeId: 'more', says: 'Add', edits: [box('b_more', 300)], baseRevision: 1 })
    return (program) => program.boards.restore(ann, id, { revision: 0, changeId: 'restore' })
  },
  'the reveal of private notes': async ({ ann }, { meetings }, id) => {
    await meetings.notes.start(ann, id)
    const round = String(await meetings.notes.idOf(ann, id))
    for (const at of [1, 2]) {
      const note = { round, id: `b_${id.slice(2)}${at}`, x: at * 200, y: 0, words: `Plum ${at}` }
      expect(await meetings.notes.write(ann, id, note)).toBeUndefined()
    }
    return (program) => program.meetings.notes.reveal(ann, id, round)
  },
}
test.each(Object.keys(works))('%s is there once or not at all, wherever the program stops', async (name) => {
  const all = await start(),
    { db, ann, programOn } = all
  const stops = async (moment: Moment): Promise<boolean> => {
    const outside = programOn(),
      id = String(await outside.boards.create(ann, 'Plan'))
    await outside.boards.edit(ann, id, { changeId: 'one', says: 'Add', edits: [box('b_one')], baseRevision: 0 })
    const send = await works[name]?.(all, outside, id)
    if (send === undefined) throw new Error(`No ${name}`)
    const before = await stateOf(outside, id),
      drafts = () => db.all('SELECT id, words FROM drafts WHERE board = $1 ORDER BY id', [id]),
      written = await drafts()

    const { db: fragile, stopAt, hasStopped } = stoppable(db),
      first = programOn(fragile),
      told: string[] = []
    first.boards.listen((_board, { kind }) => told.push(kind))
    await stateOf(first, id)
    stopAt(moment)
    const answer = await send(first).catch((error: unknown) => error)
    if (!hasStopped()) return false
    expect(answer, String(moment)).toBeInstanceOf(Stopped)
    // Nobody hears of something that may not be there.
    expect(told).toEqual([])

    const isThere = moment === 'answer',
      now = await stateOf(programOn(), id)
    expect(await changesOf(all, id)).toBe(before.revision + (isThere ? 1 : 0))
    if (!isThere) {
      expect(now, String(moment)).toEqual(before)
      expect(await drafts()).toEqual(written)
    }
    expect(await stateOf(first, id), String(moment)).toEqual(now)

    // Whoever got no answer asks again, and does not know whom.
    const second = programOn(),
      [one, two] = await Promise.all([send(second), send(first)])
    if (one !== undefined && 'changeId' in one) expect(two).toEqual(one)
    expect(await changesOf(all, id)).toBe(before.revision + 1)
    expect(await drafts()).toEqual([])
    const after = await stateOf(programOn(), id)
    expect(after.contents).not.toBe(before.contents)
    // Each reads what the other has saved when it is next asked for something.
    const [last] = await first.boards.history(id, { limit: 1 }),
      undo = { changeId: 'undo-last', connection: 'c', undoes: last?.id ?? '' }
    const [undone, twice] = await Promise.all([first.boards.undo(ann, id, undo), second.boards.undo(ann, id, undo)])
    expect(saved(undone).revision).toBe(before.revision + 2)
    expect(twice).toEqual(undone)
    for (const program of [first, second, programOn()])
      expect(await stateOf(program, id)).toEqual({ revision: before.revision + 2, contents: before.contents })
    return true
  }
  // The change, who made it, and the revision of the board.
  expect(await atEachMoment(stops)).toBeGreaterThanOrEqual(3)
})

/** The same for what is not on the board. `again` is what whoever asks a second time hears if the first one counted. */
interface Beside {
  readonly send: Send
  readonly again?: string
}
const voteOn = async ({ ann, db }: Opened, { meetings }: Program, id: string): Promise<string> => {
  await meetings.startVote(ann, id, { frames: ['b_one'], each: 2 })
  return (await db.one<{ id: string }>('SELECT id FROM votes WHERE board = $1', [id]))?.id ?? ''
}
const besides: Readonly<Record<string, (all: Opened, program: Program, id: string) => Promise<Beside>>> = {
  'a ballot': async (all, program, id) => {
    const vote = await voteOn(all, program, id)
    return { send: ({ meetings }) => meetings.cast(all.ann, id, { vote, votes: ['b_one', 'b_one'] }) }
  },
  'a vote that starts': async ({ ann }, _program, id) => ({
    send: ({ meetings }) => meetings.startVote(ann, id, { frames: ['b_one'], each: 1 }),
    again: 'changed_since',
  }),
  'a vote that is closed': async (all, program, id) => {
    const vote = await voteOn(all, program, id)
    await program.meetings.cast(all.ann, id, { vote, votes: ['b_one'] })
    return { send: ({ meetings }) => meetings.closeVote(all.ann, id, vote) }
  },
  'a timer': async ({ ann }, _program, id) => ({
    send: ({ meetings }) => meetings.timer(ann, id, { do: 'start', seconds: 60 }),
  }),
  'a private note': async ({ ann }, { meetings }, id) => {
    await meetings.notes.start(ann, id)
    const round = String(await meetings.notes.idOf(ann, id)),
      note = { round, id: `b_${id.slice(2)}`, x: 0, y: 0, words: 'Plum' }
    return { send: (program) => program.meetings.notes.write(ann, id, note) }
  },
  'a name of the board': async ({ ann }, _program, id) => ({ send: ({ boards }) => boards.rename(ann, id, 'Other') }),
  'a board that goes to the trash': async ({ ann }, _program, id) => ({
    send: ({ boards }) => boards.delete(ann, id),
    again: 'not_there',
  }),
}
test.each(Object.keys(besides))('%s counts once or not at all, wherever the program stops', async (name) => {
  const all = await start(),
    { db, ann, programOn } = all
  /** Without times and the IDs that are new each time. */
  const kept = (id: string) =>
    db.one(
      `SELECT b.title, b.deleted IS NOT NULL AS deleted,
         (SELECT json_agg(json_build_array(v.votes_each, v.closed)) FROM votes v WHERE v.board = b.id) AS votes,
         (SELECT json_agg(json_build_array(o.person, o.votes)) FROM ballots o JOIN votes v ON v.id = o.vote
           WHERE v.board = b.id) AS ballots,
         (SELECT json_agg(t.length) FROM timers t WHERE t.board = b.id) AS timers,
         (SELECT json_agg(json_build_array(d.id, d.words)) FROM drafts d WHERE d.board = b.id) AS drafts
       FROM boards b WHERE b.id = $1`,
      [id],
    )
  const prepared = async () => {
    const program = programOn(),
      id = String(await program.boards.create(ann, 'Plan'))
    await program.boards.edit(ann, id, { changeId: 'one', says: 'Add', edits: [box('b_one')], baseRevision: 0 })
    const beside = await besides[name]?.(all, program, id)
    if (beside === undefined) throw new Error(`No ${name}`)
    return { ...beside, id }
  }
  const wanted = await prepared()
  expect(await wanted.send(programOn())).toBeUndefined()
  const right = JSON.stringify(await kept(wanted.id)).replaceAll(wanted.id.slice(2), 'BOARD')

  const stops = async (moment: Moment): Promise<boolean> => {
    const { id, send, again } = await prepared(),
      before = await kept(id),
      { db: fragile, stopAt, hasStopped } = stoppable(db),
      first = programOn(fragile),
      told: string[] = []
    first.boards.listen((_board, { kind }) => told.push(kind))
    first.meetings.listen(() => told.push('meeting'))
    stopAt(moment)
    const answer = await send(first).catch((error: unknown) => error)
    if (!hasStopped()) return false
    expect(answer).toBeInstanceOf(Stopped)
    expect(told).toEqual([])
    const isThere = moment === 'answer',
      second = await send(programOn())
    if (isThere && again !== undefined) expect(second).toMatchObject({ refused: again })
    else expect(second).toBeUndefined()
    expect(before).not.toEqual(await kept(id))
    expect(JSON.stringify(await kept(id)).replaceAll(id.slice(2), 'BOARD'), String(moment)).toBe(right)
    return true
  }
  expect(await atEachMoment(stops)).toBeGreaterThanOrEqual(1)
})

/** Everything in the storage belongs to a board, or is known to be waste. */
async function storage({ db }: Opened, bucket: Awaited<ReturnType<typeof startBucket>>) {
  const used = await db.all<{ key: string; object: string }>(
      'SELECT key, object FROM files WHERE object IS NOT NULL ORDER BY key',
    ),
    unused = await db.all<{ object: string }>('SELECT object FROM files_unused'),
    known = [...used, ...unused].map(({ object }) => object)
  expect([...bucket.objects.keys()].filter((object) => !known.includes(object))).toEqual([])
  return { keys: used.map(({ key }) => key), unused: unused.length, there: used.length }
}
async function withBucket() {
  const all = await start(),
    bucket = await startBucket(),
    logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  closing.push(bucket.close, () => logged.mockRestore())
  const { db, ann, programOn } = all,
    files = openFiles(db, bucket.settings),
    id = String(await programOn(db, files).boards.create(ann, 'Plan'))
  const add = async ({ boards }: Program, from: number, to: number) => {
    for (const at of inOrder(to).slice(from - 1))
      saved(await boards.edit(ann, id, { changeId: `${at}`, says: 'Add', edits: [box(`b_${at}`)], baseRevision: 0 }))
  }
  const savedAt = async () =>
    (await db.one<{ revision: number }>('SELECT revision FROM snapshots WHERE board = $1', [id]))?.revision
  /** Every revision can be opened, whatever became of the snapshots. */
  const opensAt = async (...revisions: readonly number[]) => {
    for (const revision of revisions) {
      const old = await programOn(db, files).boards.at(id, revision)
      expect(isRefusal(old) ? old : old.reader.frames.size).toBe(revision)
    }
  }
  return { all, bucket, logged, files, id, add, savedAt, opensAt }
}

test('a program that stops while a snapshot is on its way leaves a whole board, and the next one makes it', async () => {
  const { all, bucket, logged, files, id, add, savedAt, opensAt } = await withBucket(),
    { db, programOn } = all,
    { wait, open } = gate()
  bucket.onUpload = () => wait
  const first = programOn(db, files)
  await add(first, 1, 50)
  await vi.waitFor(() => expect(bucket.asked).toBe(2))
  expect(await savedAt()).toBe(0)
  await opensAt(0, 25, 50)

  bucket.onUpload = async () => undefined
  const second = programOn(db, files)
  await add(second, 51, 51)
  await second.boards.settled()
  expect(await savedAt()).toBe(51)
  // The next one is due after 50 more changes, not after each.
  const { asked } = bucket
  await add(second, 52, 53)
  await second.boards.settled()
  expect(bucket.asked).toBe(asked)
  const after = await storage(all, bucket)
  expect(after.keys).toEqual([`${id}/51/0`])

  // The storage has the older one after all. It does not take the place of the newer one.
  open()
  await first.boards.settled()
  expect(String(logged.mock.calls)).toContain('has a newer snapshot')
  expect(await savedAt()).toBe(51)
  expect(await storage(all, bucket)).toEqual(after)
  await opensAt(0, 25, 50, 51, 53)
  expect(await stateOf(programOn(db, files), id)).toEqual(await stateOf(second, id))
})

test('a snapshot that is uploaded and not saved, wherever that stops, leaves no board without one', async () => {
  const { all, bucket, files, id, add, savedAt, opensAt } = await withBucket(),
    { db, programOn } = all,
    { db: fragile, stopAt, hasStopped } = stoppable(db),
    program = programOn(fragile, files)
  await add(program, 1, 49)
  let revision = 49
  const stops = async (moment: Moment): Promise<boolean> => {
    // The change itself is saved by then: what stops is the transaction of the snapshot.
    bucket.onUpload = async () => stopAt(moment)
    revision++
    await add(program, revision, revision)
    await program.boards.settled()
    const came = hasStopped()
    if (came && moment !== 'answer') expect(await savedAt()).toBeLessThan(revision)
    else expect(await savedAt()).toBe(revision)
    const { keys, there } = await storage(all, bucket)
    expect(keys).toEqual([`${id}/${await savedAt()}/0`])
    expect(there).toBe(1)
    await opensAt(revision)
    return came
  }
  expect(await atEachMoment(stops)).toBeGreaterThanOrEqual(2)
  await opensAt(0, 1, 49, 50, revision)

  // What nobody needs goes after a day, and nothing else does.
  await db.run("UPDATE files_unused SET since = now() - interval '2 days'")
  await files.sweep()
  expect(bucket.objects.size).toBe(1)
  expect(await storage(all, bucket)).toMatchObject({ unused: 0, there: 1 })
  expect(await stateOf(programOn(db, files), id)).toEqual(await stateOf(program, id))
})

test('undo gives the board back letter by letter, for every edit there is, and also after it was stored', async () => {
  const all = await start(),
    { ann, id, programOn } = all,
    first = programOn(),
    { boards } = first
  const prepare: RawEdit[] = [
    ...['b_1', 'b_2', 'b_3'].map((name, at) => box(name, at * 300)),
    { edit: 'connectFrames', id: 'e_1', from: { id: 'b_1' }, to: { id: 'b_2' }, label: 'then' },
    { edit: 'addComment', at: 'b_1', text: 'Why?' },
  ]
  saved(await boards.edit(ann, id, { changeId: 'prepare', says: 'Prepare', edits: prepare, baseRevision: 0 }))
  const { contents } = await stateOf(first, id)
  const done: string[] = []
  for (const { name } of boardType.edits) {
    const edit = Object.assign({ edit: name }, boardType.listed(name)?.example) as RawEdit,
      { revision } = await boards.read(id)
    const made = await boards.edit(ann, id, { changeId: name, says: name, edits: [edit], baseRevision: revision })
    if (isRefusal(made)) continue
    done.push(name)
    const sent = { changeId: `undo-${name}`, connection: 'c', undoes: made.id },
      [undone, twice] = await Promise.all([boards.undo(ann, id, sent), boards.undo(ann, id, sent)])
    expect(saved(undone).revision, name).toBe(made.revision + 1)
    expect(twice, name).toEqual(undone)
    expect(await boards.undo(ann, id, { ...sent, changeId: `again-${name}` })).toMatchObject({
      refused: 'changed_since',
      message: 'This change is undone already',
    })
    expect((await stateOf(first, id)).contents, name).toBe(contents)
  }
  expect(done.length).toBeGreaterThan(20)
  expect(await changesOf(all, id)).toBe(1 + done.length * 2)
  expect(await stateOf(programOn(), id)).toEqual(await stateOf(first, id))
})
