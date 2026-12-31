import type { Database, Files } from '@agent-kit/database'
import { type Change, isRefusal, mostPrivateNotes, type RawEdit } from '@agent-whiteboard/engine'
import { afterEach, expect, test, vi } from 'vitest'
import type { Boards } from './boards.ts'
import { crew } from './crew.ts'
import { Meetings } from './meetings.ts'
import { lastingDatabase, opened, openedBoards } from './opened.testing.ts'
import type { Actor } from './rules/people.ts'
import { Shelf } from './shelf.ts'
import { SavedTemplates } from './templates.ts'

/** What happens at the same moment, and while something is on its way to the database. */
const origin = 'http://localhost:4400',
  staff = crew(origin)
const closing: (() => unknown)[] = []
afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close()
})
async function start() {
  const all = await openedBoards(staff)
  closing.push(all.close)
  return all
}
const box = (id: string, x = 0): RawEdit => ({ edit: 'addFrame', id, x, y: 0, width: 80, height: 60, label: id })
const add = (boards: Boards, actor: Actor, board: string, name: string, x = 0) =>
  boards.edit(actor, board, { changeId: `add-${name}`, says: 'Add', edits: [box(`b_${name}`, x)], baseRevision: 0 })
const inOrder = (count: number) => Array.from({ length: count }, (_, at) => at + 1)
const revisions = (changes: readonly unknown[]) => changes.map((one) => (one as Change).revision).sort((a, b) => a - b)
const stateOf = async (boards: Boards, id: string) => {
  const { reader, revision, snapshot } = await boards.read(id)
  return { revision, frames: reader.frames.size, contents: Buffer.from(snapshot()).toString() }
}
/** Something that waits until it is let go. */
function gate() {
  let open = (): void => undefined
  const wait = new Promise<void>((resolve) => {
    open = resolve
  })
  return { wait, open }
}

test('changes sent at the same moment are saved one after the other, and memory and database say the same', async () => {
  const { boards, boardsOn, ann, id } = await start()
  const made = await Promise.all(inOrder(30).map((at) => add(boards, ann, id, String(at), at * 100)))
  expect(revisions(made)).toEqual(inOrder(30))
  const now = await stateOf(boards, id)
  expect(now).toMatchObject({ revision: 30, frames: 30 })
  expect(await stateOf(boardsOn(), id)).toEqual(now)
  // Each was told and saved in the order in which it happened.
  expect((await boards.history(id)).map(({ revision }) => revision)).toEqual(inOrder(30).reverse())
})

test('one request that arrives several times at once is one change', async () => {
  const { boards, ann, id } = await start()
  const made = await Promise.all(inOrder(8).map(() => add(boards, ann, id, 'same')))
  expect(new Set(made.map((one) => JSON.stringify(one))).size).toBe(1)
  expect(await stateOf(boards, id)).toMatchObject({ revision: 1, frames: 1 })
})

test('two servers that overlap for a moment take turns, and both end up with the same board', async () => {
  const { boards, boardsOn, ann, id } = await start(),
    other = boardsOn()
  const made = await Promise.all(
    inOrder(20).map((at) => add(at % 2 === 0 ? boards : other, ann, id, String(at), at * 100)),
  )
  expect(revisions(made)).toEqual(inOrder(20))
  // Each plays what the other has saved when it is next asked to change something.
  await add(boards, ann, id, 'one', 5_000)
  await add(other, ann, id, 'two', 6_000)
  await boards.undo(ann, id, { changeId: 'undo-one', connection: 'agent', undoes: 'h_none' })
  expect(await stateOf(other, id)).toEqual(await stateOf(boards, id))
  expect(await stateOf(other, id)).toMatchObject({ revision: 22, frames: 22 })
})

test('a change that cannot be saved is not on the board either, and the next one can be', async () => {
  const { db, boards, boardsOn, ann, id } = await start(),
    heard: string[] = []
  boards.listen((_board, { kind }) => heard.push(kind))
  await add(boards, ann, id, 'first')
  const before = await stateOf(boards, id)
  // The last thing that is written, so all else would have been saved.
  await db.run('ALTER TABLE boards ADD CONSTRAINT stuck CHECK (revision < 2)')
  await expect(add(boards, ann, id, 'second', 100)).rejects.toThrow('stuck')
  expect(await stateOf(boards, id)).toEqual(before)
  expect(await stateOf(boardsOn(), id)).toEqual(before)
  expect(heard).toEqual(['changed'])
  await db.run('ALTER TABLE boards DROP CONSTRAINT stuck')
  expect(await add(boards, ann, id, 'second', 100)).toMatchObject({ revision: 2 })
  expect(await stateOf(boardsOn(), id)).toEqual(await stateOf(boards, id))
})

test('nobody sees a change before it is saved, and whoever opens the board meanwhile gets it whole', async () => {
  const { db, boardsOn, ann, id } = await start(),
    { wait, open } = gate()
  let isWritten = (): void => undefined
  const written = new Promise<void>((resolve) => {
    isWritten = resolve
  })
  const slow: Database = {
    ...db,
    transaction: (work, options) =>
      db.transaction(async (sql) => {
        const done = await work(sql)
        isWritten()
        await wait
        return done
      }, options),
  }
  const boards = boardsOn(slow)
  const saving = add(boards, ann, id, 'slow')
  await written
  // It is in memory as it was, and the next change waits behind the one that is being saved.
  expect(await stateOf(boards, id)).toMatchObject({ revision: 0, frames: 0 })
  const next = add(boards, ann, id, 'next', 100),
    settled = boards.settled().then(() => 'settled')
  expect(await Promise.race([next, settled, Promise.resolve('waits')])).toBe('waits')
  open()
  expect(revisions(await Promise.all([saving, next]))).toEqual([1, 2])
  expect(await settled).toBe('settled')
  expect(await stateOf(boards, id)).toMatchObject({ revision: 2, frames: 2 })
})

test('snapshots are made in the background, one at a time, and one that fails is made later', async () => {
  const { db, files, boardsOn, ann, id } = await start(),
    { wait, open } = gate()
  let running = 0,
    most = 0,
    uploads = 0
  const slow: Files = {
    ...files,
    upload: async (bytes) => {
      uploads++
      running++
      most = Math.max(most, running)
      await wait
      running--
      if (uploads === 1) throw new Error('The bucket is away')
      return files.upload(bytes)
    },
  }
  const boards = boardsOn(db, slow),
    logged = vi.spyOn(console, 'error').mockImplementation(() => undefined),
    savedAt = async () => (await db.one<{ revision: number }>('SELECT revision FROM snapshots'))?.revision
  // Changes go on while the storage does not answer, and nothing piles up in front of it.
  for (const at of inOrder(130)) {
    await add(boards, ann, id, String(at), at * 100)
    if (at === 50) await vi.waitFor(() => expect(uploads).toBe(1))
  }
  expect([uploads, await savedAt()]).toEqual([1, 0])
  open()
  await boards.settled()
  expect(String(logged.mock.calls)).toContain('The bucket is away')
  logged.mockRestore()
  expect([uploads, most, await savedAt()]).toEqual([2, 1, 130])
  // The one before is gone, and what was saved opens at each revision.
  expect(await db.all('SELECT key FROM files')).toEqual([{ key: `${id}/130/0` }])
  const again = boardsOn()
  expect(await stateOf(again, id)).toEqual(await stateOf(boards, id))
  const old = await again.at(id, 40)
  expect(isRefusal(old) ? old : old.reader.frames.size).toBe(40)
})

test('a server that stops saves what it was asked for before', async () => {
  const { url: database, remove } = await lastingDatabase()
  closing.push(remove)
  const first = await opened({ database, origin, people: staff.people }),
    key = staff.people.allow(staff.join('ann').id)
  const from = (app: typeof first.app) => async (path: string, body?: object) => {
    const reply = await app.request(`/v1${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    // biome-ignore lint/suspicious/noExplicitAny: a board, or what came of a change
    return (await reply.json()) as any
  }
  const { board } = await from(first.app)('/boards', { title: 'Plan' })
  const sent = inOrder(70).map((at) =>
    from(first.app)(`/boards/${board}/edits`, { revision: 0, says: 'Add', edits: [box(`b_${at}`, at * 100)] }),
  )
  await sent[0]
  await first.close()
  const made = (await Promise.all(sent)).filter(({ revision }) => revision !== undefined)
  expect(made.length).toBeGreaterThan(0)

  const again = await opened({ database, origin, people: staff.people })
  closing.push(again.close)
  const { revision, frames } = await from(again.app)(`/boards/${board}`)
  expect([revision, frames.length]).toEqual([made.length, made.length])
})

test('a limit holds when several things are added at once', async () => {
  const { db, boards, ann, id } = await start(),
    shelf = new Shelf(db, boards),
    templates = new SavedTemplates(db, boards),
    meetings = new Meetings(db, boards),
    { id: person } = ann.person
  await add(boards, ann, id, 'kept')
  await db.run("INSERT INTO folders SELECT 'f_' || at, $1, 'Old' FROM generate_series(1, 199) AS at", [person])
  await db.run("INSERT INTO templates SELECT 't_' || at, $1, 'Old', '{}', '' FROM generate_series(1, 199) AS at", [
    person,
  ])
  await meetings.notes.start(ann, id)
  const round = String(await meetings.notes.idOf(ann, id)),
    { ofOne } = mostPrivateNotes
  await db.run(
    `INSERT INTO drafts (id, board, person, by_name, words, x, y)
     SELECT 'd_' || at, $1, $2, 'ann', '', 0, 0 FROM generate_series(2, $3::integer) AS at`,
    [id, person, ofOne],
  )
  const tries: Readonly<Record<string, (at: number) => Promise<unknown>>> = {
    folders: (at) => shelf.addFolder(ann, `New ${at}`),
    templates: (at) => templates.save(ann, id, ['b_kept'], `New ${at}`),
    drafts: (at) => meetings.notes.write(ann, id, { round, id: `b_note${at}`, x: 0, y: 0, words: 'Plum' }),
  }
  for (const [table, once] of Object.entries(tries)) {
    const done = await Promise.all(inOrder(5).map(once))
    expect(done.filter((one) => !isRefusal(one)).length, table).toBe(1)
    expect(await db.one(`SELECT count(*) AS count FROM ${table}`)).toEqual({ count: table === 'drafts' ? ofOne : 200 })
  }
})

test('two owners who take each other off a board at once leave one of them', async () => {
  const { db, boards, signUp, ann, id } = await start(),
    bob = await signUp('bob'),
    as = ({ person }: Actor) => `member:${staff.home}:${person.id}` as const
  await boards.share(id, { principal: as(bob), role: 'owner' }, () => undefined)
  const done = await Promise.allSettled([ann, bob].map((one) => boards.unshare(id, as(one), () => undefined)))
  expect(done.map(({ status }) => status).toSorted()).toEqual(['fulfilled', 'rejected'])
  expect(await db.all('SELECT role FROM shares')).toEqual([{ role: 'owner' }])
})

test('a private note written during the reveal is either revealed or still private, and never lost', async () => {
  const { db, boards, ann, id } = await start(),
    meetings = new Meetings(db, boards)
  await Promise.all(inOrder(3).map(() => meetings.notes.start(ann, id)))
  expect(await db.one('SELECT count(*) AS count FROM rounds')).toEqual({ count: 1 })
  const round = String(await meetings.notes.idOf(ann, id)),
    write = (at: number) => meetings.notes.write(ann, id, { round, id: `b_${at}`, x: at * 200, y: 0, words: 'Plum' })
  const reveal = () => meetings.notes.reveal(ann, id, round)
  const [first, second, revealed, twice, ...late] = await Promise.all([
    ...[write(1), write(2), reveal(), reveal()],
    ...[write(3), write(4)],
  ])
  expect([first, second, revealed]).toEqual([undefined, undefined, undefined])
  for (const one of [twice, ...late]) expect(one).toMatchObject({ refused: 'changed_since' })
  expect((await stateOf(boards, id)).frames).toBe(2)
  expect(await db.all('SELECT 1 FROM drafts')).toEqual([])
})

test('several votes started at once leave one, and a ballot counts only for the one that it is about', async () => {
  const { db, boards, ann, id } = await start(),
    meetings = new Meetings(db, boards)
  await add(boards, ann, id, 'pear')
  const asked = { frames: ['b_pear'], each: 1 }
  await Promise.all(inOrder(4).map(() => meetings.startVote(ann, id, asked)))
  const rows = await db.all<{ id: string }>('SELECT id FROM votes')
  expect(rows).toHaveLength(1)
  const vote = rows[0]?.id ?? ''
  const [cast] = await Promise.all([
    meetings.cast(ann, id, { vote, votes: ['b_pear'] }),
    meetings.clearVote(ann, id, vote),
  ])
  expect(cast).toBeUndefined()
  expect(await db.all('SELECT 1 FROM ballots')).toEqual([])
})
