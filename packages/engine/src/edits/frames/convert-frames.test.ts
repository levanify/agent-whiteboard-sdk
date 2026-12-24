import { expect, test } from 'vitest'
import { type BoardEdit, board, boards, describeBoard } from '../../index.ts'
import { isRefusal, type Refusal } from '../../kernel/define/refusal.ts'
import { bytesOfText, textOfBytes } from '../../xml/encoding.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
let id = 0
const context = {
  ids: { next: () => String(++id) },
  author: 'u_1',
  now: '2026-04-01T00:00:00Z',
  upload: () => undefined,
}
const host = { context: () => context }
const frame = { x: 0, y: 0, width: 200, height: 100, clip: true }
const note = { preset: 'note', fill: '#ffe27a', colour: '#192738', size: 16, bold: false, italic: false } as const
/** A note that says Milk with an arrow to a frame, and a comment on it. */
function drawn(...edits: readonly BoardEdit[]) {
  const session = boards.create('Kinds', host)
  value(
    session.edit([
      { edit: 'addFrame', id: 'b_note', label: 'Milk', ...frame },
      { edit: 'styleFrame', id: 'b_note', ...note, underline: true },
      { edit: 'addFrame', id: 'b_box', label: 'Shop', ...frame, x: 400 },
      { edit: 'connectFrames', id: 'e_1', from: { id: 'b_note' }, to: { id: 'b_box' } },
      ...edits,
    ]),
  )
  const seen = () => {
    if (session.reader === undefined) throw new Error('Closed')
    return describeBoard(session.reader)
  }
  const style = (key: string) => seen().frames.find((item) => item.id === key)?.style
  const convert = (to: string, ...ids: string[]) => session.edit([{ edit: 'convertFrames', ids, to } as BoardEdit])
  return { session, seen, style, convert }
}

test('a note becomes text and a box, keeps its words, lines and comments, and one undo brings it back', () => {
  const { session, seen, style, convert } = drawn({
    edit: 'addComment',
    at: 'b_note/0.5/0.5',
    text: 'Oat?',
  } as BoardEdit)
  const before = value(session.save()),
    { connectors, comments } = seen()
  expect(comments).toHaveLength(1)
  value(convert('text', 'b_note', 'b_box'))
  expect(style('b_note')).toEqual({ ...note, preset: 'text', fill: 'none', size: 18, underline: true })
  expect(style('b_box')).toMatchObject({ preset: 'text', fill: 'none', size: 18 })
  expect(seen()).toMatchObject({ connectors, comments })
  expect(seen().frames.map(({ label, width, height }) => [label, width, height])).toEqual([
    ['Milk', 200, 100],
    ['Shop', 200, 100],
  ])
  value(convert('rect', 'b_note'))
  expect(style('b_note')).toMatchObject({ preset: 'rect', fill: '#ffffff', size: 14, underline: true })
  value(session.undo())
  value(session.undo())
  expect(value(session.save())).toEqual(before)
})

test('what somebody chose stays, and one shape for another changes nothing but the shape', () => {
  const { style, convert } = drawn({ edit: 'restyleFrames', ids: ['b_note'], set: { fill: '#aabbcc', bold: true } })
  value(convert('rect', 'b_note'))
  expect(style('b_note')).toEqual({ ...note, preset: 'rect', fill: '#aabbcc', size: 14, bold: true, underline: true })
  value(convert('rect', 'b_box'))
  value(convert('cloud', 'b_box'))
  expect(style('b_box')).toMatchObject({ preset: 'cloud', fill: '#ffffff' })
  const again = style('b_box')
  value(convert('cloud', 'b_box'))
  expect(style('b_box')).toEqual(again)
})

test('a table, a picture, a locked frame or one that is gone is refused, and then nothing changes', () => {
  const { session, convert } = drawn(
    { edit: 'addFrame', id: 'b_table', label: '', ...frame, y: 300 },
    {
      edit: 'setBoardTable',
      id: 'b_table',
      columns: [{ id: 'c_1', label: 'Name', width: 120 }],
      rows: [{ id: 'r_1', height: 32, cells: [null] }],
    },
    { edit: 'lockFrame', id: 'b_box', locked: true },
  )
  const before = value(session.save())
  expect(convert('note', 'b_note', 'b_table')).toMatchObject({
    refused: 'invalid',
    message: expect.stringMatching(/^b_table is a table. Leave it out/),
  })
  expect(convert('note', 'b_note', 'b_box')).toMatchObject({ refused: 'locked' })
  expect(convert('note', 'b_note', 'b_gone')).toMatchObject({ refused: 'deleted' })
  expect(value(session.save())).toEqual(before)
})

test('frames of an older board, with or without a style, can be converted and put back', () => {
  const old = {
    version: 1,
    title: 'Old',
    frames: [
      { id: 'b_1', parent: null, ...frame, label: 'Bare', locked: false },
      { id: 'b_2', parent: null, ...frame, label: 'Go on?', locked: false, style: { ...note, preset: 'diamond' } },
    ],
  }
  const session = value(boards.open(bytesOfText(JSON.stringify(old)), host))
  value(session.edit([{ edit: 'convertFrames', ids: ['b_1', 'b_2'], to: 'note' }]))
  expect([...(session.reader?.frames.values() ?? [])].map((item) => item.style)).toEqual([note, note])
  value(session.undo())
  expect(JSON.parse(textOfBytes(value(session.save())))).toEqual(old)
  expect(board.listed('convertFrames')?.example).toBeDefined()
})

test('a note with a tag, a reaction and a bold word keeps them as a box', () => {
  const { session, style, convert } = drawn(
    { edit: 'tagFrames', ids: ['b_note'], add: [{ name: 'Later' }] },
    { edit: 'reactToFrame', id: 'b_note', emoji: '👍', on: true },
    { edit: 'writeFrame', id: 'b_note', runs: [{ text: 'Oat ', bold: true }, { text: 'milk' }] },
  )
  const about = () => {
    const item = Array.from(session.reader?.frames.values() ?? []).find(({ label }) => label === 'Oat milk')
    return { tags: item?.tags, reactions: item?.reactions, runs: item?.runs }
  }
  const before = about()
  expect(before).toMatchObject({
    tags: [{ name: 'Later' }],
    reactions: [{ emoji: '👍' }],
    runs: [{ text: 'Oat ', bold: true }, { text: 'milk' }],
  })
  value(convert('rect', 'b_note'))
  expect(style('b_note')?.preset).toBe('rect')
  expect(about()).toEqual(before)
})

test('a card becomes a note with all that was written on it, in its place in the kanban, and undo brings it back', () => {
  const { session, style, seen, convert } = drawn(
    { edit: 'addKanban', id: 'b_k', x: 0, y: 400, title: 'Launch', columns: [{ id: 'b_c1', title: 'To do' }] },
    { edit: 'addCard', id: 'b_a', column: 'b_c1', title: 'Buy oats', description: 'Not the old ones', person: 'Ana' },
    { edit: 'addCard', id: 'b_b', column: 'b_c1', title: 'Second', due: '2026-07-03' },
  )
  const before = value(session.save()),
    at = (key: string) => session.reader?.frames.get(key as never)
  value(convert('note', 'b_a', 'b_box'))
  expect(style('b_a')).toEqual(note)
  expect(style('b_box')).toEqual(note)
  expect(at('b_a')).toMatchObject({ parent: 'b_c1', label: 'Buy oats\nNot the old ones\nAna' })
  expect(at('b_a')).not.toHaveProperty('card')
  expect(at('b_b')?.y).toBe((at('b_a')?.y ?? 0) + (at('b_a')?.height ?? 0) + 10)
  const { connectors } = seen()
  value(session.undo())
  expect(value(session.save())).toEqual(before)
  value(session.redo())
  expect(at('b_a')?.label).toContain('Ana')
  expect(seen().connectors).toEqual(connectors)
})

test('a note becomes a card that looks like one, and a frame with others in it does not', () => {
  const { session, style } = drawn({
    edit: 'addFrame',
    id: 'b_in',
    label: 'In',
    ...frame,
    x: 410,
    width: 50,
    height: 50,
  })
  const before = value(session.save())
  value(session.edit([{ edit: 'setCard', id: 'b_note', person: 'Ana' }]))
  expect(style('b_note')).toMatchObject({ preset: 'rounded', fill: '#ffffff', underline: true })
  value(session.undo())
  expect(value(session.save())).toEqual(before)
  value(session.edit([{ edit: 'reparentFrame', id: 'b_in', parent: 'b_box' }]))
  expect(session.edit([{ edit: 'setCard', id: 'b_box', person: 'Ana' }])).toMatchObject({ refused: 'invalid' })
})

test('code that becomes a box looks like a box', () => {
  const { style, convert } = drawn()
  value(convert('code', 'b_note'))
  expect(style('b_note')).toMatchObject({ preset: 'code', fill: '#f5f7fa', size: 13 })
  value(convert('rect', 'b_note'))
  expect(style('b_note')).toMatchObject({ preset: 'rect', fill: '#ffffff', size: 14 })
})

test('a tagged note with a bold word becomes a card with another title, and a note again', () => {
  const { session, convert } = drawn(
    { edit: 'tagFrames', ids: ['b_note'], add: [{ name: 'Later' }] },
    { edit: 'writeFrame', id: 'b_note', runs: [{ text: 'Oat ', bold: true }, { text: 'milk' }] },
  )
  const at = () => session.reader?.frames.get('b_note' as never)
  const before = value(session.save())
  value(session.edit([{ edit: 'setCard', id: 'b_note', title: 'Oat flakes', person: 'Ana' }]))
  expect(at()).toMatchObject({ label: 'Oat flakes', tags: [{ name: 'Later' }], card: { person: 'Ana' } })
  value(convert('note', 'b_note'))
  expect(at()).toMatchObject({ label: 'Oat flakes\nAna', tags: [{ name: 'Later' }] })
  value(session.undo())
  value(session.undo())
  expect(value(session.save())).toEqual(before)
})
