import {
  type BoardReader,
  boards,
  type FileView,
  isRefusal,
  type Meeting,
  type PersonHere,
} from '@agent-whiteboard/engine'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Together } from '../together.ts'
import type { Command } from './frame-properties.tsx'
import { doneNews, duration, follow, meetingNews } from './news.ts'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})
const pass = (milliseconds: number) => vi.advanceTimersByTimeAsync(milliseconds)
const person = (name: string, connection = `c_${name}`, via: PersonHere['via'] = 'web'): PersonHere => ({
  id: `u_${name}`,
  name,
  via,
  connection,
  here: {},
})

/** A board that Me looks at with others. `said` is all that a screen reader is given to read. */
function open() {
  const said: string[] = [],
    together = new Together(async () => undefined),
    listeners = new Set<() => void>()
  let id = 0,
    author = 'Me'
  const session = boards.create('News', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: `u_${author}`,
      authorName: author,
      now: '2026-04-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  const change = (by: string, edit: Command) => {
    author = by
    const failed = session.edit([edit])
    if (isRefusal(failed)) throw new Error(failed.message)
    for (const listener of listeners) listener()
  }
  change('Me', { edit: 'addFrame', id: 'b_1', x: 0, y: 0, width: 10, height: 10, label: 'Milk', clip: false })
  change('Me', { edit: 'addComment', at: 'b_1/0/0', text: 'Enough?' })
  const stop = follow({
    host: {
      subscribe: (listener) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      view: () => ({ reader: session.reader, me: { id: 'u_Me', name: 'Me' } }) as FileView<BoardReader>,
    },
    together,
    nameOf: () => 'Milk',
    say: (words) => said.push(words),
  })
  together.hear({ kind: 'joined', connection: 'c_Me' })
  const people = (...all: readonly PersonHere[]) => together.hear({ kind: 'people', people: [person('Me'), ...all] })
  const comment = session.reader?.margin.comments[0]?.id ?? ''
  return { together, said, people, change, comment, stop }
}
const timer = { byName: 'Ann', length: 60_000, left: 60_000, running: true }

test('who is here, who joins and who leaves is said once, and not that somebody loads the page again', async () => {
  const { said, people } = open()
  people(person('Ann'), person('Ann', 'c_other'), person('Bo'))
  await pass(4_000)
  people(person('Bo'))
  await pass(500)
  people(person('Ann', 'c_new'), person('Bo'))
  await pass(4_000)
  people(person('Bo'), person('Helper', 'c_helper', 'agent'))
  await pass(4_000)
  expect(said).toEqual(['Ann and Bo are here', 'Helper joined', 'Ann left'])
})

test('that others move, point and choose is never said', async () => {
  const { together, said, people } = open()
  people(person('Ann'))
  await pass(4_000)
  for (let x = 0; x < 50; x++) {
    together.hear({ kind: 'moved', moved: [{ connection: 'c_Ann', here: { pointer: { x, y: 0 }, chosen: ['b_1'] } }] })
    await pass(200)
  }
  expect(said).toEqual(['Ann is here'])
})

test('a timer is said when it starts, pauses and ends', async () => {
  const { together, said } = open()
  const hear = (meeting: Meeting) => together.hear({ kind: 'meeting', meeting })
  hear({ timer, vote: null, round: null })
  await pass(20_000)
  hear({ timer: { ...timer, left: 40_000, running: false }, vote: null, round: null })
  await pass(100_000)
  hear({ timer: { ...timer, left: 40_000 }, vote: null, round: null })
  await pass(39_000)
  expect(said).toEqual([
    'Ann started a timer of 1 minute',
    'The timer is paused with 40 seconds left',
    'The timer goes on with 40 seconds left',
  ])
  await pass(2_000)
  expect(said.at(-1)).toBe('Time is up')
})

test('a vote is said when it starts and when it ends, with what won, and not each vote', () => {
  const vote = { id: 'v_1', byName: 'Ann', frames: ['b_1', 'b_2'], each: 3 },
    none: Meeting = { timer: null, vote: null, round: null },
    begun: Meeting = { timer: null, vote: { ...vote, state: 'open', voted: 0, mine: [] }, round: null },
    voted: Meeting = { timer: null, vote: { ...vote, state: 'open', voted: 1, mine: ['b_1'] }, round: null },
    totals = [
      { frame: 'b_1', votes: 2 },
      { frame: 'b_2', votes: 0 },
    ],
    closed: Meeting = { timer: null, vote: { ...vote, state: 'closed', voted: 1, totals }, round: null }
  const nameOf = (id: string) => (id === 'b_1' ? 'Milk' : 'Tea')
  expect(meetingNews(none, begun, nameOf)).toEqual(['Ann started a vote on 2 frames. Everybody has 3 votes'])
  expect(meetingNews(begun, voted, nameOf)).toEqual([])
  expect(meetingNews(voted, closed, nameOf)).toEqual(['The vote is closed. Milk: 2 votes'])
  expect(meetingNews(closed, none, nameOf)).toEqual([])
})

test('an answer to a comment of mine is said, and nothing else that others write', () => {
  const { said, change, comment } = open()
  change('Ann', { edit: 'renameFrame', id: 'b_1', label: 'Oat milk' })
  change('Ann', { edit: 'addComment', at: 'b_1/0/0', text: 'Another one' })
  change('Me', { edit: 'replyToComment', comment, text: 'Well?' })
  expect(said).toEqual([])
  change('Ann', { edit: 'replyToComment', comment, text: 'Two bottles' })
  change('Ann', { edit: 'renameFrame', id: 'b_1', label: 'Milk' })
  expect(said).toEqual(['Ann replied to your comment: Two bottles'])
})

test('a length of time is said in words', () => {
  expect([500, 60_000, 90_000, 3_661_000].map(duration)).toEqual([
    '1 second',
    '1 minute',
    '1 minute 30 seconds',
    '1 hour 1 minute 1 second',
  ])
})

test('a move or a new size is said with the place or the size, and anything else by its name', () => {
  const move: Command = { edit: 'moveFrame', id: 'b_1', x: 40.125, y: -2 }
  const called = (id: string) => ({ b_doing: 'Doing', b_call: 'Call Bob' })[id] ?? 'something else',
    said = (edits: readonly Command[], message: string) => doneNews(edits, message, called)
  expect(said([move], 'Move frame')).toBe('Moved to 40 across, -2 down')
  expect(said([move, { ...move, id: 'b_2' }], 'Move frames')).toBe('Done: Move frames')
  expect(said([{ edit: 'resizeFrame', id: 'b_1', width: 180, height: 80 }], 'Resize')).toBe('180 wide, 80 high')
  const card = { edit: 'moveCard', id: 'b_1', column: 'b_doing' } as const
  expect(said([{ ...card, before: 'b_call' }], 'Move card')).toBe('Moved to Doing, above Call Bob')
  expect(said([card], 'Move card')).toBe('Moved to Doing, at the end')
  expect(said([{ ...card, column: null, x: 0, y: 0 }], 'Move card')).toBe('Moved out of the kanban')
})
