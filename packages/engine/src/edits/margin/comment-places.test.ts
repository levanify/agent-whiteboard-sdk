import { expect, test } from 'vitest'
import {
  board,
  boardSwap,
  boards,
  deletionOf,
  describeBoard,
  differences,
  isRefusal,
  OpenArtifact,
  type RawEdit,
  type Refusal,
} from '../../index.ts'
import { find } from '../../read/find.ts'

let next = 0
const as = (author: string, authorName: string) => ({
  ids: { next: () => String(++next) },
  ...{ author, authorName, isOwner: author === 'u_ann' },
  now: '2026-01-01T00:00:00Z',
  upload: () => undefined,
})
const ann = as('u_ann', 'Ann'),
  bob = as('u_bob', 'Bob'),
  settle = { now: ann.now, fresh: 'no' } as const
function done<T extends object>(result: T) {
  if ('refusal' in result) throw new Error(JSON.stringify(result.refusal))
  return result as Exclude<T, { refusal: unknown }>
}
function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
const box = (id: string, x: number, label = id) =>
  ({ edit: 'addFrame', id: `b_${id}`, x, y: 0, width: 100, height: 60, label, clip: true }) satisfies RawEdit
const line = {
  edit: 'connectFrames',
  id: 'e_1',
  from: { id: 'b_one', side: 'right' },
  to: { id: 'b_two', side: 'left' },
  line: 'straight',
} satisfies RawEdit
const say = (at: string, text: string) => ({ edit: 'addComment', at, text }) satisfies RawEdit

function open() {
  const file = new OpenArtifact(board, board.empty('Plan')),
    edit = (...more: readonly RawEdit[]) => done(file.request(more, ann, settle)),
    refused = (...more: readonly RawEdit[]) => {
      const result = file.request(more, ann, settle)
      return 'refusal' in result ? result.refusal : undefined
    }
  edit(box('one', 0), box('two', 300), line)
  return {
    file,
    edit,
    refused,
    text: () => new TextDecoder().decode(file.save()),
    said: (text: string) => {
      const found = file.reader.margin.comments.find((one) => one.text === text)
      if (found === undefined) throw new Error(`No comment ${text}`)
      return found
    },
    where: () =>
      value(boards.discussions(file.reader)).map(({ comment, x, y }) => ({ says: String(comment.text), x, y })),
  }
}

test('a comment on a line stays with the line, and one on the board stays where it is', () => {
  const plan = open()
  plan.edit(say('e_1/0.25', 'On the line'), say('e_1', 'Its middle'), say('board/-40.5/120', 'On nothing'))
  expect(plan.where()).toEqual(
    expect.arrayContaining([
      { says: 'On the line', x: 150, y: 30 },
      { says: 'Its middle', x: 200, y: 30 },
      { says: 'On nothing', x: -40.5, y: 120 },
    ]),
  )
  plan.edit({ edit: 'moveFrame', id: 'b_two', x: 500, y: 0 })
  expect(plan.where()).toEqual(
    expect.arrayContaining([
      { says: 'On the line', x: 200, y: 30 },
      { says: 'On nothing', x: -40.5, y: 120 },
    ]),
  )
  const copy = new OpenArtifact(board, plan.file.save())
  expect(new TextDecoder().decode(copy.save())).toBe(plan.text())
})

test('refuses places that are not there or are written wrongly', () => {
  const plan = open(),
    before = plan.text()
  for (const at of [
    'e_9',
    'e_1/2',
    'e_1/0.5/0.5',
    'e_1/',
    'board',
    'board/1',
    'board/1/2/3',
    'board/x/1',
    'board/1e9/1',
  ])
    expect(plan.refused(say(at, 'Hello'))).toMatchObject({ refused: 'deleted' })
  expect(plan.refused(say('board/99999999999999/0', 'Too far'))).toMatchObject({ refused: 'deleted' })
  expect(plan.text()).toBe(before)
})

test('a line with comments goes only together with them, as a frame does, and undo brings both back', () => {
  const plan = open()
  plan.edit(say('e_1/0.4', 'Why this way?'))
  const before = plan.text()
  expect(plan.refused({ edit: 'disconnectFrames', id: 'e_1' })).toMatchObject({
    refused: 'invalid',
    message: 'Delete its comments first',
  })
  const gone = plan.edit(...deletionOf(plan.file.reader, 'e_1'))
  expect(plan.file.reader.edges.size + plan.file.reader.margin.comments.length).toBe(0)
  done(plan.file.accept(gone.undo, settle, {}, 'undo'))
  expect(plan.text()).toBe(before)
  // Deleting a frame takes its lines, and what is said about those.
  plan.edit(...deletionOf(plan.file.reader, 'b_one'))
  expect([...plan.file.reader.frames.keys()]).toEqual(['b_two'])
  expect(plan.file.reader.margin.comments).toEqual([])
})

test('drawing a line cannot be undone once somebody has commented on it', () => {
  const plan = open()
  const drawn = plan.edit({ ...line, id: 'e_2' })
  done(plan.file.request([say('e_2', 'Not needed?')], bob, settle))
  expect(plan.file.accept(drawn.undo, settle, {}, 'undo')).toMatchObject({ refusal: { refused: 'changed_since' } })
  plan.edit({ edit: 'deleteComment', comment: plan.said('Not needed?').id })
  done(plan.file.accept(drawn.undo, settle, {}, 'undo'))
  expect(plan.file.reader.edges.size).toBe(1)
})

test('one deletes a line while another comments on it: the comment is refused', () => {
  const plan = open(),
    late = done(new OpenArtifact(board, plan.file.save()).request([say('e_1/0.4', 'Wait')], bob, settle))
  plan.edit({ edit: 'disconnectFrames', id: 'e_1' })
  expect(plan.file.accept(late.edits, settle, {})).toMatchObject({ refusal: { refused: 'deleted' } })
})

test('an earlier version takes away comments on lines that it does not have, and undo brings them back', () => {
  const plan = open(),
    old = new OpenArtifact(board, plan.file.save())
  plan.edit({ ...line, id: 'e_2' }, say('e_2', 'On the new line'), say('e_1', 'Stays'), say('board/5/5', 'Stays too'))
  const newer = plan.text(),
    swap = boardSwap(plan.file.reader, old.reader)
  if (swap === undefined) throw new Error('Nothing differs')
  const step = done(plan.file.accept([swap], settle, {}, 'undo'))
  expect(
    plan
      .where()
      .map(({ says }) => says)
      .sort(),
  ).toEqual(['Stays', 'Stays too'])
  done(plan.file.accept(step.undo, settle, {}, 'undo'))
  expect(plan.text()).toBe(newer)
})

test('a reading of the board says where each comment is, whole or in parts', () => {
  const plan = open()
  plan.edit(say('b_one/1/0', 'Frame'), say('e_1/0.25', 'Line'), say('board/900/900', 'Board'))
  const read = (part?: Parameters<typeof describeBoard>[1]) =>
    describeBoard(plan.file.reader, part)
      .comments.map(({ text, x, y }) => `${text} ${x} ${y}`)
      .sort()
  expect(read()).toEqual(['Board 900 900', 'Frame 100 0', 'Line 150 30'])
  expect(read({ region: { x: 800, y: 800, width: 200, height: 200 } })).toEqual(['Board 900 900'])
  expect(read({ ids: ['e_1'] })).toEqual(['Line 150 30'])
  expect(read({ text: 'boar' })).toEqual(['Board 900 900'])
  expect(find(plan.file.reader, { text: 'Line' })).toMatchObject([
    { on: 'e_1', kind: 'comment', box: { x: 138, y: 18 } },
  ])
  expect(find(plan.file.reader, { text: 'Board' })).toMatchObject([{ kind: 'comment', box: { x: 888, y: 888 } }])
})

test('two versions say on what a comment is new', () => {
  const plan = open(),
    old = new OpenArtifact(board, plan.file.save())
  plan.edit(say('e_1', 'Why?'), say('board/5/5', 'Here'))
  expect(
    differences(old.reader, plan.file.reader)
      .map(({ says }) => says)
      .sort(),
  ).toEqual([
    'Added the comment “Here” by Ann on the board',
    'Added the comment “Why?” by Ann on the connector from “one” to “two”',
  ])
})

const react = (comment: string, on = true, emoji = '👍') =>
  ({ edit: 'reactToComment', comment, emoji, on }) satisfies RawEdit
test('people react to a comment and to a reply, each for themselves, and take it back', () => {
  const plan = open()
  plan.edit(say('b_one', 'Ship it?'))
  const comment = plan.said('Ship it?').id
  plan.edit({ edit: 'replyToComment', comment, text: 'Yes' })
  const reply = plan.said('Ship it?').replies[0]?.id ?? '',
    before = plan.text()
  const mine = plan.edit(react(comment), react(reply))
  done(plan.file.request([react(comment)], bob, settle))
  expect(plan.said('Ship it?')).toMatchObject({
    reactions: [
      { emoji: '👍', by: 'u_ann', byName: 'Ann' },
      { emoji: '👍', by: 'u_bob', byName: 'Bob' },
    ],
    replies: [{ reactions: [{ emoji: '👍', by: 'u_ann' }] }],
  })
  expect(plan.refused(react(comment))).toMatchObject({ refused: 'invalid' })
  expect(plan.refused(react(comment, false, '🎉'))).toMatchObject({ refused: 'invalid' })
  expect(plan.refused(react('m_none'))).toMatchObject({ refused: 'deleted' })
  // My undo leaves what Bob thinks.
  done(plan.file.accept(mine.undo, settle, {}, 'undo'))
  expect(plan.said('Ship it?').reactions).toMatchObject([{ by: 'u_bob' }])
  done(plan.file.request([react(comment, false)], bob, settle))
  expect(plan.text()).toBe(before)
})

test('a reaction that came in the meantime outlives the undo of new words, and says so in the differences', () => {
  const plan = open()
  plan.edit(say('b_one', 'Ship it?'))
  const comment = plan.said('Ship it?').id
  plan.edit({ edit: 'replyToComment', comment, text: 'Yes' })
  const reply = plan.said('Ship it?').replies[0]?.id ?? ''
  const words = plan.edit({ edit: 'editComment', comment: reply, text: 'Yes, today' }),
    old = new OpenArtifact(board, plan.file.save())
  done(plan.file.request([react(reply), react(comment, true, '🎉')], bob, settle))
  expect(differences(old.reader, plan.file.reader).map(({ says }) => says)).toEqual([
    'Changed the reactions to the comment “Ship it?” by Ann on “one”',
  ])
  done(plan.file.accept(words.undo, settle, {}, 'undo'))
  expect(plan.said('Ship it?')).toMatchObject({
    reactions: [{ emoji: '🎉', by: 'u_bob' }],
    replies: [{ text: 'Yes', reactions: [{ emoji: '👍', by: 'u_bob' }] }],
  })
})
