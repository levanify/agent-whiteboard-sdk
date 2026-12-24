import { board as boardType, isRefusal, mostPrivateNotes } from '@agent-whiteboard/engine'
import { afterEach, expect, test } from 'vitest'
import { Boards, mostFrames } from './boards.ts'
import { crew } from './crew.ts'
import { Crowd } from './crowd.ts'
import { Meetings } from './meetings.ts'
import { type Actor, personOf } from './people.ts'
import { openStore } from './store.ts'

const closing: (() => void)[] = []
afterEach(() => {
  for (const close of closing.splice(0)) close()
})
/** A board and a round on it, without a page in between. */
async function round(mostWeight?: number) {
  const store = openStore(':memory:'),
    staff = crew('http://localhost:4400'),
    crowd = new Crowd(store, staff.people),
    boards = new Boards(store, () => undefined, crowd, mostWeight),
    meetings = new Meetings(store, boards),
    heard: string[] = []
  closing.push(store.close)
  const known = await staff.people.identity(staff.join('Ann Lee').id)
  if (known === null) throw new Error('Nobody is there')
  const ann = personOf(known)
  const id = boards.create(ann, 'Plan')
  if (isRefusal(id)) throw new Error(id.message)
  boards.listen((_board, event) => heard.push(event.kind))
  expect(meetings.notes.start(ann, id)).toBeUndefined()
  const name = meetings.notes.idOf(ann, id)
  if (isRefusal(name)) throw new Error(name.message)
  /** Straight into the table, as writing each one takes a while. */
  const fill = (count: number, words = 'Plum') =>
    store.together(() => {
      for (let at = 0; at < count; at++)
        store.run(
          'INSERT INTO drafts VALUES (?, ?, ?, ?, ?, ?, ?)',
          `b_${at}`,
          id,
          ann.person.id,
          'Ann Lee',
          words,
          at * 200,
          0,
        )
    })
  const drafts = () => store.all('SELECT 1 FROM drafts').length
  return { store, boards, meetings, ann, id, name, fill, drafts, heard }
}
const framesOn = (boards: Boards, id: string) => boards.read(id).reader.frames.size

test('as many private notes as a board can have are revealed as one change', async () => {
  const { boards, meetings, ann, id, name, fill, drafts } = await round()
  fill(mostPrivateNotes.inAll)
  const more = { round: name, id: 'b_more', x: 0, y: 0, words: 'More' }
  // Ann has more than her share here, so somebody else asks.
  expect(meetings.notes.write(ann, id, more)).toMatchObject({ refused: 'too_many' })
  expect(meetings.notes.reveal(ann, id, name)).toBeUndefined()
  expect([framesOn(boards, id), boards.read(id).revision, drafts()]).toEqual([1_000, 1, 0])
  const [change] = boards.history(id)
  expect(boards.undo(ann, id, { changeId: 'undo-reveal', connection: 'c', undoes: change?.id ?? '' })).toMatchObject({
    revision: 2,
  })
  expect(framesOn(boards, id)).toBe(0)
})
test('a reveal that would make the board too large leaves everything as it was', async () => {
  const heavy = await round(3_000)
  heavy.fill(10, 'x'.repeat(2_000))
  const refused = heavy.meetings.notes.reveal(heavy.ann, heavy.id, heavy.name)
  expect(refused).toMatchObject({ refused: 'too_large', message: expect.stringContaining('still private') })
  expect([framesOn(heavy.boards, heavy.id), heavy.boards.read(heavy.id).revision, heavy.drafts()]).toEqual([0, 0, 10])
  expect(heavy.heard).toEqual([])

  const { boards, meetings, ann, id, name, fill, drafts } = await round()
  const { reader } = boards.read(id)
  const many = boardType.open(boardType.empty('Plan'))
  expect(many.frames.size).toBe(0)
  for (let at = 0; at < mostFrames / 1_000; at++) {
    const notes = Array.from({ length: 1_000 }, () => '')
    const edits = [{ edit: 'insertNotes', notes, x: 0, y: at * 100_000 }]
    expect(isRefusal(boards.edit(ann, id, { changeId: `fill-${at}000`, says: 'Fill', edits, baseRevision: at }))).toBe(
      false,
    )
  }
  fill(1)
  expect(meetings.notes.reveal(ann, id, name)).toMatchObject({ refused: 'too_large' })
  expect([reader.frames.size, drafts()]).toEqual([mostFrames, 1])
})
test('if saving fails half way, the notes stay private and the board stays as it was', async () => {
  const { store, boards, meetings, ann, id, name, fill, drafts, heard } = await round()
  fill(3)
  store.run('CREATE TRIGGER no BEFORE DELETE ON rounds BEGIN SELECT RAISE(ABORT, "disk"); END')
  expect(() => meetings.notes.reveal(ann, id, name)).toThrow()
  expect([framesOn(boards, id), boards.read(id).revision, boards.history(id).length, drafts()]).toEqual([0, 0, 0, 3])
  expect(heard).toEqual([])
  store.run('DROP TRIGGER no')
  expect(meetings.notes.reveal(ann, id, name)).toBeUndefined()
  expect([framesOn(boards, id), drafts()]).toEqual([3, 0])
})
test('a key for reading writes and reveals nothing', async () => {
  const { meetings, ann, id, name } = await round(),
    agent: Actor = { ...ann, via: 'agent', shownAs: 'Claude for Ann Lee', mayEdit: false }
  const note = { round: name, id: 'b_1', x: 0, y: 0, words: 'Plum' }
  for (const no of [
    meetings.notes.start(agent, id),
    meetings.notes.write(agent, id, note),
    meetings.notes.reveal(agent, id, name),
  ])
    expect(no).toMatchObject({ refused: 'not_allowed' })
})
