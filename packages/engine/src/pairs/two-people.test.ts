import { describe, expect, test } from 'vitest'
import { type BoardReader, deletionOf, isRefusal } from '../index.ts'
import type { RawEdit } from '../kernel/define/edit.ts'
import { mustBe } from '../kernel/define/must-be.ts'
import { objectId } from '../model/spatial-index.ts'
import { asks } from './asks.ts'
import { kinds } from './kinds.ts'
import {
  accept,
  ask,
  crowded,
  type Done,
  falseReason,
  type Open,
  oneOf,
  opened,
  person,
  said,
  saidWithoutRoom,
  saved,
  sent,
  type Told,
  takeBack,
} from './walk.ts'

/** What Bob does to the same frame, or right beside it. */
const inBetween: Readonly<Record<string, (state: BoardReader) => readonly RawEdit[]>> = {
  moves: () => [{ edit: 'moveFrame', id: 'b_1', x: 33, y: 44 }],
  deletes: (state) => deletionOf(state, 'b_1') ?? [],
  renames: () => [{ edit: 'renameFrame', id: 'b_1', label: 'Q3 by Bob' }],
  tags: () => [{ edit: 'tagFrames', ids: ['b_1'], add: [{ name: 'Bob' }] }],
  resizes: () => [{ edit: 'resizeFrame', id: 'b_1', width: 260, height: 180 }],
  restyles: () => [{ edit: 'restyleFrames', ids: ['b_1'], set: { fill: '#aabbcc' } }],
  locks: () => [{ edit: 'lockFrame', id: 'b_1', locked: true }],
  'puts it into another': () => [{ edit: 'reparentFrame', id: 'b_1', parent: 'b_3' }],
  'puts a table on it': () => [
    {
      edit: 'setBoardTable',
      id: 'b_1',
      columns: [{ id: 'c_9', label: 'By Bob', width: 90 }],
      rows: [{ id: 'r_9', height: 24, cells: ['East'] }],
    },
  ],
  'makes it a card': () => [{ edit: 'setCard', id: 'b_1', person: 'Bob' }],
  'closes the discussion': () => [{ edit: 'resolveComment', comment: 'm_1' }],
  'answers too': () => [{ edit: 'replyToComment', comment: 'm_1', text: 'Bob says so' }],
}
const isDone = (result: Told): result is Done => !isRefusal(result)

describe('one person changes a frame that another one changes too, and then takes it back', () => {
  const examples = asks.flatMap(({ usual }) => usual),
    many = oneOf(7)
  test.each(kinds.map(([name, kind], at) => [name, kind, at] as const))('%s', (_name, kind, nth) => {
    const start = saved(kind),
      problems: string[] = []
    const hers = examples.flatMap((edit) => {
      const change = ask(opened(start), [edit])
      return isDone(change) ? [{ edit, change }] : []
    })
    const his = Object.entries(inBetween).flatMap(([name, edits]) => {
      const file = opened(start),
        said = edits(file.reader),
        change = said.length === 0 ? undefined : ask(file, said, person('Bob'))
      return change === undefined || isRefusal(change) ? [] : [{ name, said, change, alone: saidWithoutRoom(file) }]
    })
    const pairs = hers.flatMap((ann) => his.map((bob) => ({ ann, bob })))
    for (const { ann, bob } of pairs.filter((_, index) => (index + nth) % many === 0)) {
      const wrong = (what: string) => problems.push(`${JSON.stringify(ann.edit)}, Bob ${bob.name}: ${what}`)
      const checked = (file: Open, result: Told, edits: readonly RawEdit[]): result is Done => {
        if (isDone(result)) return true
        const odd = falseReason(result, edits, said(file))
        if (odd !== undefined) wrong(`${odd}. ${result.refused}: ${result.message}`)
        return false
      }
      try {
        // Bob was first, and Ann had not seen it.
        const late = opened(start)
        late.replay(bob.change)
        const his = said(late),
          change = accept(late, ann.change.edits, bob.change.touched)
        if (!checked(late, change, [ann.edit])) {
          if (said(late) !== his) wrong('Refused, but the board changed')
        } else {
          for (const two of crowded(late)) wrong(two)
          const both = said(late),
            other = opened(start)
          if (said(opened(late.save())) !== both) wrong('The saved board opens as another one')
          other.replay(bob.change)
          other.replay(change)
          if (said(other) !== both) wrong('Others get another board')
          const back = takeBack(late, change)
          if (!isDone(back)) wrong(`Undo is refused. ${back.message}`)
          else if (said(late) !== his) wrong('Undo gives another board')
          else if (!isDone(takeBack(late, back)) || said(late) !== both) wrong('Redo gives another board')
        }
        // Ann was first. She takes hers back after Bob's.
        const first = opened(start)
        first.replay(ann.change)
        const hisToo = accept(first, bob.change.edits, ann.change.touched)
        if (!checked(first, hisToo, bob.said)) continue
        const both = said(first),
          back = takeBack(first, ann.change, sent(hisToo.touched))
        if (!checked(first, back, [ann.edit])) {
          if (said(first) !== both) wrong('Undo is refused, but the board changed')
          continue
        }
        if (saidWithoutRoom(first) !== bob.alone) wrong('Undo changed something of Bob')
        opened(first.save())
      } catch (problem) {
        wrong(problem instanceof Error ? (problem.stack ?? problem.message).slice(0, 600) : String(problem))
      }
    }
    expect(problems).toEqual([])
  })
})

const replies = (file: Open) => file.reader.margin.comments[0]?.replies.map(({ text }) => text)
describe('two people in one discussion', () => {
  const start = saved({ it: {} })
  const answer = (text: string) => [{ edit: 'replyToComment', comment: 'm_1', text }]
  test('taking back a reply leaves what the other one wrote and closed', () => {
    const file = opened(start),
      ann = ask(file, answer('From Ann')),
      bob = ask(file, [...answer('From Bob'), { edit: 'resolveComment', comment: 'm_1' }], person('Bob'))
    if (!isDone(ann) || !isDone(bob)) throw new Error('Both can answer')
    const back = takeBack(file, ann, bob.touched)
    expect(replies(file)).toEqual(['From Bob'])
    expect(file.reader.margin.comments[0]?.open).toBe(false)
    if (!isDone(back)) throw new Error('She can take hers back')
    expect(isDone(takeBack(file, back))).toBe(true)
    expect(replies(file)).toEqual(['From Ann', 'From Bob'])
  })
  test('nothing brings a deleted discussion back but the undo of deleting it', () => {
    const file = opened(start),
      reply = ask(file, answer('From Ann')),
      gone = ask(file, [{ edit: 'deleteComment', comment: 'm_1' }])
    if (!isDone(reply) || !isDone(gone)) throw new Error('She can do both')
    expect(takeBack(file, reply)).toMatchObject({ refused: 'deleted' })
    expect(file.reader.margin.comments).toEqual([])
    expect(isDone(takeBack(file, gone))).toBe(true)
    expect(replies(file)).toEqual(['From Ann'])
  })
  test('an undo that was stored before it said what it takes back still works', () => {
    const file = opened(start),
      before = said(file),
      reply = ask(file, answer('From Ann'))
    if (!isDone(reply)) throw new Error('She can answer')
    const old = JSON.parse(JSON.stringify(reply.undo), (key, value) => (key === 'from' ? undefined : value))
    expect(isDone(takeBack(file, { ...reply, undo: old }))).toBe(true)
    expect(said(file)).toBe(before)
  })
})

test('a card keeps the room for the tag of the other one when one of two is taken back', () => {
  const card = { width: 240, height: 90, card: { person: 'Ana' } },
    tag = (name: string) => [{ edit: 'tagFrames', ids: ['b_1'], add: [{ name }] }],
    heightOf = (file: Open) => file.reader.frames.get(mustBe(objectId, 'b_1'))?.height
  const alone = opened(saved({ it: card })),
    file = opened(saved({ it: card })),
    before = heightOf(file)
  ask(alone, tag('Bob'), person('Bob'))
  const ann = ask(file, tag('Ann')),
    bob = ask(file, tag('Bob'), person('Bob'))
  if (!isDone(ann) || !isDone(bob)) throw new Error('Both can tag it')
  takeBack(file, ann, bob.touched)
  expect(heightOf(file)).toBe(heightOf(alone))
  takeBack(file, bob)
  expect(heightOf(file)).toBe(before)
})
