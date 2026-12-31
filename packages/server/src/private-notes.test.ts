import { board as boardType, isRefusal, mostPrivateNotes } from '@agent-whiteboard/engine'
import { afterEach, expect, test } from 'vitest'
import { agentFor, crew } from './crew.ts'
import { openedBoards } from './opened.testing.ts'
import type { PromisedBoards } from './promised.testing.ts'
import { mostFrames } from './services/changes.ts'

const closing: (() => unknown)[] = []
afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close()
})
/** A board and a round on it, without a page in between. */
async function round(mostWeight?: number) {
  const staff = crew('http://localhost:4400'),
    { db, boards, meetings, ann, id, close } = await openedBoards(staff, { name: 'Ann Lee', most: mostWeight }),
    heard: string[] = []
  closing.push(close)
  boards.listen((_board, event) => heard.push(event.kind))
  expect(await meetings.notes.start(ann, id)).toBeUndefined()
  const name = await meetings.notes.idOf(ann, id)
  if (isRefusal(name)) throw new Error(name.message)
  /** Straight into the table, as writing each one takes a while. */
  const fill = (count: number, words = 'Plum') =>
    db.run(
      `INSERT INTO drafts (id, board, person, by_name, words, x, y)
       SELECT 'b_' || at, $1, $2, 'Ann Lee', $3, at * 200, 0 FROM generate_series(0, $4::integer - 1) AS at ORDER BY at`,
      [id, ann.person.id, words, count],
    )
  const drafts = async () => (await db.all('SELECT 1 FROM drafts')).length
  return { db, boards, meetings, ann, id, name, fill, drafts, heard }
}
const framesOn = async (boards: PromisedBoards, id: string) => (await boards.read(id)).reader.frames.size

test('as many private notes as a board can have are revealed as one change', async () => {
  const { boards, meetings, ann, id, name, fill, drafts } = await round()
  await fill(mostPrivateNotes.inAll)
  const more = { round: name, id: 'b_more', x: 0, y: 0, words: 'More' }
  // Ann has more than her share here, so somebody else asks.
  expect(await meetings.notes.write(ann, id, more)).toMatchObject({ refused: 'too_many' })
  expect(await meetings.notes.reveal(ann, id, name)).toBeUndefined()
  expect([await framesOn(boards, id), (await boards.read(id)).revision, await drafts()]).toEqual([1_000, 1, 0])
  const [change] = await boards.history(id)
  expect(
    await boards.undo(ann, id, { changeId: 'undo-reveal', connection: 'c', undoes: change?.id ?? '' }),
  ).toMatchObject({
    revision: 2,
  })
  expect(await framesOn(boards, id)).toBe(0)
})
test('a reveal that would make the board too large leaves everything as it was', async () => {
  const heavy = await round(3_000)
  await heavy.fill(10, 'x'.repeat(2_000))
  const refused = await heavy.meetings.notes.reveal(heavy.ann, heavy.id, heavy.name)
  expect(refused).toMatchObject({ refused: 'too_large', message: expect.stringContaining('still private') })
  expect([
    await framesOn(heavy.boards, heavy.id),
    (await heavy.boards.read(heavy.id)).revision,
    await heavy.drafts(),
  ]).toEqual([0, 0, 10])
  expect(heavy.heard).toEqual([])

  const { boards, meetings, ann, id, name, fill, drafts } = await round()
  const { reader } = await boards.read(id)
  const many = boardType.open(boardType.empty('Plan'))
  expect(many.frames.size).toBe(0)
  for (let at = 0; at < mostFrames / 1_000; at++) {
    const notes = Array.from({ length: 1_000 }, () => '')
    const edits = [{ edit: 'insertNotes', notes, x: 0, y: at * 100_000 }]
    expect(
      isRefusal(await boards.edit(ann, id, { changeId: `fill-${at}000`, says: 'Fill', edits, baseRevision: at })),
    ).toBe(false)
  }
  await fill(1)
  expect(await meetings.notes.reveal(ann, id, name)).toMatchObject({ refused: 'too_large' })
  expect([reader.frames.size, await drafts()]).toEqual([mostFrames, 1])
})
test('if saving fails half way, the notes stay private and the board stays as it was', async () => {
  const { db, boards, meetings, ann, id, name, fill, drafts, heard } = await round()
  await fill(3)
  await db.transaction(async (sql) => {
    await sql.run("CREATE FUNCTION no() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE 'disk'; END $$")
    await sql.run('CREATE TRIGGER no BEFORE DELETE ON rounds FOR EACH ROW EXECUTE FUNCTION no()')
  })
  await expect(meetings.notes.reveal(ann, id, name)).rejects.toThrow('refused it [P0001] in: DELETE FROM rounds')
  expect([
    await framesOn(boards, id),
    (await boards.read(id)).revision,
    (await boards.history(id)).length,
    await drafts(),
  ]).toEqual([0, 0, 0, 3])
  expect(heard).toEqual([])
  await db.run('DROP TRIGGER no ON rounds')
  expect(await meetings.notes.reveal(ann, id, name)).toBeUndefined()
  expect([await framesOn(boards, id), await drafts()]).toEqual([3, 0])
})
test('a key for reading writes and reveals nothing', async () => {
  const { meetings, ann, id, name } = await round(),
    agent = agentFor(ann, 'Claude', ['read'])
  const note = { round: name, id: 'b_1', x: 0, y: 0, words: 'Plum' }
  for (const no of [
    await meetings.notes.start(agent, id),
    await meetings.notes.write(agent, id, note),
    await meetings.notes.reveal(agent, id, name),
  ])
    expect(no).toMatchObject({ refused: 'not_allowed' })
})
