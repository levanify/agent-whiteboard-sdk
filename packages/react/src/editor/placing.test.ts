import { type BoardEdit, scene } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { MemoryBoard } from '../memory-board.ts'
import type { Command } from './frame-properties.tsx'
import { afterWriting, aimed, drawnBox, placing } from './placing.ts'
import type { Kind } from './steps.ts'

const add = (id: string, x: number, y: number, width = 100, height = 100): BoardEdit => ({
  edit: 'addFrame',
  id,
  x,
  y,
  width,
  height,
  label: id,
  clip: false,
})
const section = (id: string, x: number, y: number, width = 600, height = 400): readonly Command[] => [
  add(id, x, y, width, height),
  {
    edit: 'styleFrame',
    id,
    preset: 'section',
    fill: '#ffffff',
    colour: '#192738',
    size: 16,
    bold: true,
    italic: false,
  },
]
function board(...edits: readonly Command[]) {
  const made = new MemoryBoard()
  const edit = (more: readonly Command[]) => {
    const failure = made.edit(more)
    if (failure !== undefined) throw new Error(failure.refusal.message)
  }
  if (edits.length > 0) edit(edits)
  const frames = () => scene(made.view().reader)
  const at = (id: string) => frames().find((frame) => frame.id === id)
  const blocked = () => {
    const all = new Set<string>()
    for (const { id, parent } of frames())
      if (parent !== null && (at(parent)?.locked === true || all.has(parent))) all.add(id)
    return all
  }
  /** Places something the way a press on the board does, in one change. */
  const place = (kind: Kind, x: number, y: number, width: number, height: number) => {
    const { id, edits } = placing(kind, { x, y, width, height }, { frames: frames(), blocked: blocked() })
    edit(edits)
    return id
  }
  return { made, edit, frames, at, place }
}
const none = { others: [], reach: 7, grid: false }

test('a click puts the usual size around the pointer, and what is near pulls it into line as with moving', () => {
  const click = { from: undefined, to: { x: 300, y: 200 }, isEven: false, fromMiddle: false }
  expect(aimed('note', click, none).box).toEqual({ x: 210, y: 110, width: 180, height: 180 })
  const near = { ...none, others: [{ x: 0, y: 114, width: 100, height: 40 }] },
    { box, guides } = aimed('note', click, near)
  expect(box).toMatchObject({ x: 210, y: 114 })
  expect(guides).toHaveLength(1)
  expect(aimed('note', click, undefined).box).toMatchObject({ y: 110 })
  expect(aimed('note', { ...click, to: { x: 307, y: 200 } }, { ...none, grid: true }).box).toMatchObject({
    x: 220,
    y: 120,
  })
})
test('a drag draws the size, in any direction, with equal sides or from the middle', () => {
  const how = { isEven: false, fromMiddle: false }
  expect(drawnBox({ x: 100, y: 100 }, { x: 340, y: 220 }, how)).toEqual({ x: 100, y: 100, width: 240, height: 120 })
  expect(drawnBox({ x: 340, y: 220 }, { x: 100, y: 100 }, how)).toEqual({ x: 100, y: 100, width: 240, height: 120 })
  expect(drawnBox({ x: 100, y: 100 }, { x: 20, y: 150 }, { ...how, isEven: true })).toEqual({
    x: 20,
    y: 100,
    width: 80,
    height: 80,
  })
  expect(drawnBox({ x: 100, y: 100 }, { x: 150, y: 130 }, { ...how, fromMiddle: true })).toEqual({
    x: 50,
    y: 70,
    width: 100,
    height: 60,
  })
})
test('what has a size of its own follows the drag instead of being stretched', () => {
  const drag = { from: { x: 0, y: 0 }, to: { x: 500, y: 300 }, isEven: false, fromMiddle: false }
  expect(aimed('ellipse', drag, none).box).toEqual({ x: 0, y: 0, width: 500, height: 300 })
  expect(aimed('kanban', drag, none).box).toEqual({ x: 76, y: 108, width: 848, height: 384 })
  // Words need the height of a line, and a card the height of its title.
  expect(aimed('text', { ...drag, to: { x: 300, y: 8 } }, none).box).toEqual({ x: 0, y: 0, width: 300, height: 40 })
  expect(aimed('taskCard', { ...drag, to: { x: 300, y: 8 } }, none).box).toMatchObject({ width: 300, height: 42 })
})
test('everything that can be placed stands where it was shown, and one undo takes it away', async () => {
  for (const kind of [
    'note',
    'text',
    'box',
    'ellipse',
    'section',
    'code',
    'taskCard',
    'table',
    'kanban',
    'schedule',
    'mindMap',
  ] as const) {
    const { made, at, frames, place } = board(),
      { box } = aimed(kind, { from: undefined, to: { x: 1000, y: 500 }, isEven: false, fromMiddle: false }, none)
    const id = place(kind, box.x, box.y, box.width, box.height)
    expect(at(id), kind).toMatchObject(box)
    await made.undo()
    expect(frames(), kind).toEqual([])
  }
})
test('a drawn size is kept, also by a card', () => {
  const { at, place } = board()
  expect(at(place('note', 0, 0, 300, 120))).toMatchObject({ x: 0, y: 0, width: 300, height: 120, label: '' })
  expect(at(place('taskCard', 0, 500, 400, 140))).toMatchObject({ x: 0, y: 500, width: 400, height: 140 })
})
test('it goes into the section, lane or column it is placed in, and stays where it was put', async () => {
  const { made, at, frames, place } = board(...section('b_section', 0, 0), {
    edit: 'addKanban',
    id: 'b_kanban',
    title: 'Work',
    x: 1000,
    y: 0,
  })
  expect(at(place('note', 100, 100, 180, 180))).toMatchObject({ parent: 'b_section', x: 100, y: 100 })
  const column = frames().find((frame) => frame.kanban === 'column'),
    { x, y } = column ?? { x: 0, y: 0 }
  const card = place('taskCard', x + 10, y + 60, 240, 90)
  expect(at(card)?.parent).toBe(column?.id ?? 'a column')
  await made.undo()
  expect(at(card)).toBeUndefined()
  // Other things do not go into a kanban.
  expect(at(place('note', x + 10, y + 60, 180, 180))?.parent).toBeNull()
})
test('a locked section takes nothing, and a turned one takes what lies on it as people see it', () => {
  const { at, edit, place } = board(...section('b_a', 0, 0), ...section('b_b', 1000, 0, 600, 100))
  edit([
    { edit: 'lockFrame', id: 'b_a', locked: true },
    { edit: 'restyleFrames', ids: ['b_b'], set: { degrees: 90 } },
  ])
  expect(at(place('note', 100, 100, 180, 180))?.parent).toBeNull()
  // It stands upright now: from 1250 to 1350, and from -250 to 350.
  expect(at(place('note', 1290, -210, 20, 20))).toMatchObject({ parent: 'b_b', x: 1290, y: -210 })
  expect(at(place('note', 1010, 40, 20, 20))?.parent).toBeNull()
})
test('a section that is drawn around things takes them in, and lies behind what it only touches', async () => {
  const { made, at, edit, frames, place } = board(
    add('b_in', 100, 100),
    add('b_half', 550, 100),
    add('b_locked', 300, 100),
    add('b_out', 900, 100),
  )
  edit([{ edit: 'lockFrame', id: 'b_locked', locked: true }])
  const before = frames().map(({ id, parent, x, y }) => ({ id, parent, x, y }))
  const id = place('section', 0, 0, 600, 400)
  expect(at('b_in')).toMatchObject({ parent: id, x: 100, y: 100 })
  expect([at('b_half')?.parent, at('b_locked')?.parent, at('b_out')?.parent]).toEqual([null, null, null])
  const order = frames().map((frame) => String(frame.id))
  expect(order.indexOf(id)).toBeLessThan(order.indexOf('b_half'))
  await made.undo()
  expect(frames().map(({ id, parent, x, y }) => ({ id, parent, x, y }))).toEqual(before)
})
test('a text without words goes away, and a note or a shape stays', () => {
  const { made, at, edit, place } = board(),
    reader = () => made.view().reader
  const [text, note] = [place('text', 0, 0, 200, 40), place('note', 300, 0, 180, 180)]
  const [words, sticky] = [at(text), at(note)]
  if (words === undefined || sticky === undefined) throw new Error('Not there')
  expect(afterWriting(sticky, undefined, reader())).toEqual([])
  expect(afterWriting(sticky, { edit: 'renameFrame', id: note, label: '' }, reader())).toHaveLength(1)
  const says: Command = { edit: 'renameFrame', id: text, label: 'Words' }
  expect(afterWriting(words, says, reader())).toEqual([says])
  edit(afterWriting(words, { edit: 'writeFrame', id: text, runs: [{ text: ' ', bold: true }] }, reader()))
  expect(at(text)).toBeUndefined()
})
