import { readFile } from 'node:fs/promises'
import { beforeAll, expect, test } from 'vitest'
import {
  type BoardEdit,
  boards,
  eraser,
  type FontBook,
  isRefusal,
  labelMarks,
  loadFonts,
  type Refusal,
  scene,
  shapeMarks,
  vector,
} from '../../index.ts'
import { insideFace } from '../../model/face.ts'
import { textOfBytes } from '../../xml/encoding.ts'

let fonts: FontBook
beforeAll(async () => {
  fonts = await loadFonts((file) => readFile(new URL(`../../../fonts/${file}`, import.meta.url)))
})
function value<T>(result: T | Refusal | undefined): T {
  if (result === undefined) throw new Error('Nothing there')
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
function sample(...edits: readonly BoardEdit[]) {
  let id = 100
  const session = boards.create('Flip', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  value(session.edit(edits))
  return session
}
type Session = ReturnType<typeof sample>
const box = (id: string, x: number, more = {}) =>
  ({ ...{ edit: 'addFrame', id, x, y: 0, width: 100, height: 60, label: id, clip: false }, ...more }) as BoardEdit
const shape = (id: string, preset: string, more = {}) =>
  ({
    ...{ edit: 'styleFrame', id, preset, fill: '#ffffff', colour: '#192738', size: 14, bold: false, italic: false },
    ...more,
  }) as BoardEdit
const at = (session: Session, id: string) => value(scene(value(session.reader)).find((frame) => frame.id === id))
const placeOf = (session: Session, id: string) => {
  const { x, y } = at(session, id)
  return [x, y]
}
const edge = (session: Session, id = 'e_1') =>
  value([...value(session.reader).edges.values()].find((one) => one.id === id))
const flip = (axis: 'x' | 'y', ...ids: readonly string[]) => ({ edit: 'flipFrames', ids: [...ids], axis }) as const
/** Flips, and makes sure that one undo and one redo bring back the very same board. */
function flipped(session: Session, edit: BoardEdit) {
  const before = textOfBytes(value(session.save()))
  value(session.edit([edit]))
  const after = textOfBytes(value(session.save()))
  value(session.undo())
  expect(textOfBytes(value(session.save()))).toBe(before)
  value(session.redo())
  expect(textOfBytes(value(session.save()))).toBe(after)
  return session
}
/** All corners of the outline of a frame, in its own measures. */
const spots = (session: Session, id: string) =>
  shapeMarks(at(session, id))
    .marks.flatMap(({ at: { d } }) => [...String(d).matchAll(/(-?[\d.]+) (-?[\d.]+)/g)])
    .map(([, x, y]) => [Math.round(Number(x)), Math.round(Number(y))])

test('one shape is mirrored where it is, twice is as before, and its words are not mirrored', () => {
  const session = sample(box('b_1', 40), shape('b_1', 'arrowRight')),
    before = spots(session, 'b_1')
  expect(before).toContainEqual([100, 30])
  flipped(session, flip('x', 'b_1'))
  expect(placeOf(session, 'b_1')).toEqual([40, 0])
  // Half a border stays inside.
  expect(spots(session, 'b_1')).toContainEqual([1, 30])
  expect(spots(session, 'b_1')).not.toContainEqual([100, 30])
  const label = labelMarks(at(session, 'b_1'), fonts).marks
  expect(label.map(({ text }) => text)).toEqual(['b_1'])
  expect(label.every(({ at }) => at['transform'] === undefined)).toBe(true)
  value(session.edit([flip('x', 'b_1')]))
  expect(at(session, 'b_1').style).toEqual({ ...at(session, 'b_1').style, flipX: undefined })
  expect(spots(session, 'b_1')).toEqual(before)
})
test('the words and the part that takes a press are where the mirrored shape is', () => {
  const session = sample(box('b_1', 0, { width: 200, height: 200 }), shape('b_1', 'callout'))
  const labelY = () => Number(labelMarks(at(session, 'b_1'), fonts).marks[0]?.at['y'])
  expect(labelY()).toBeLessThan(100)
  value(session.edit([flip('y', 'b_1')]))
  expect(labelY()).toBeGreaterThan(100)
  const triangle = sample(box('b_1', 0, { width: 200, height: 200 }), shape('b_1', 'triangle'), flip('y', 'b_1'))
  expect(insideFace(at(triangle, 'b_1'), { x: 8, y: 8 })).toBe(true)
  expect(insideFace(at(triangle, 'b_1'), { x: 8, y: 192 })).toBe(false)
})
test('several change places around the middle of all, with what is in them and the lines between them', () => {
  const session = sample(
    box('b_1', 0, { width: 200, height: 200 }),
    box('b_2', 20, { y: 30 }),
    { edit: 'reparentFrame', id: 'b_2', parent: 'b_1' },
    box('b_3', 400),
    shape('b_3', 'rect', { degrees: 30 }),
    {
      ...{ edit: 'connectFrames', id: 'e_1', from: { id: 'b_1', side: 'right' }, to: { id: 'b_3', side: 'top' } },
      bends: [{ x: 300, y: 20 }],
    },
    box('b_4', 900),
    { edit: 'connectFrames', id: 'e_2', from: { id: 'b_3', side: 'right' }, to: { id: 'b_4', side: 'left' } },
  )
  const other = { edge: edge(session, 'e_2'), frame: at(session, 'b_4') }
  flipped(session, flip('x', 'b_1', 'b_3'))
  const right = 450 + (100 * Math.cos(Math.PI / 6) + 60 * Math.sin(Math.PI / 6)) / 2
  expect(placeOf(session, 'b_1')[0]).toBeCloseTo(right - 200)
  expect(placeOf(session, 'b_2')[0]).toBeCloseTo(right - 120)
  expect(placeOf(session, 'b_3')[0]).toBeCloseTo(right - 500)
  expect(at(session, 'b_3').style?.degrees).toBe(-30)
  expect(edge(session)).toMatchObject({ from: { side: 'left' }, to: { side: 'top' } })
  expect(edge(session, 'e_2')).toEqual(other.edge)
  expect(at(session, 'b_4').x).toBe(other.frame.x)
})
test('a loose line is mirrored with its bends when it is chosen', () => {
  const line = { edit: 'connectFrames', id: 'e_1', from: { x: 0, y: 0 }, to: { x: 100, y: 50 } } as const
  const session = sample({ ...line, bends: [{ x: 20, y: 60 }] })
  flipped(session, flip('x', 'e_1'))
  expect(edge(session)).toMatchObject({ from: { x: 100, y: 0 }, to: { x: 0, y: 50 }, via: [{ x: 30, y: 35 }] })
})
test('a stroke is mirrored, and the eraser finds it where it is seen', () => {
  const samples = [
    [2, 2],
    [2, 98],
    [98, 98],
  ].map(([x = 0, y = 0]) => ({ x, y, pressure: 1 }))
  const session = sample({ edit: 'drawStroke', colour: '#102040', width: 4, samples } as BoardEdit)
  const [{ id } = { id: '' }] = scene(value(session.reader))
  const finds = (x: number, y: number) =>
    eraser(value(session.reader))({ x: x - 3, y }, { x: x + 3, y }, 2).length === 1
  const { x, y, width } = at(session, id)
  expect([finds(x + 2, y + 40), finds(x + width - 2, y + 40)]).toEqual([true, false])
  flipped(session, flip('x', id))
  expect([finds(x + 2, y + 40), finds(x + width - 2, y + 40)]).toEqual([false, true])
  const picture = textOfBytes(
    value(vector(value(session.reader), { x: 0, y: 0, width: 120, height: 120 }, fonts)).bytes,
  )
  expect(picture).toContain(`matrix(-1 0 0 1 ${width} 0)`)
})
test('what looks the same, is locked, is gone or stands in a kanban is refused with a reason', () => {
  const session = sample(
    box('b_1', 0),
    box('b_2', 200),
    { edit: 'addKanban', id: 'b_3', title: 'Launch', columns: [{ id: 'b_4', title: 'To do' }], x: 0, y: 300 },
    { edit: 'connectFrames', id: 'e_1', from: { id: 'b_1' }, to: { id: 'b_2' } },
    { edit: 'lockFrame', id: 'b_2', locked: true },
  )
  for (const [edit, says] of [
    [flip('x', 'b_1'), /b_1.* looks the same when it is flipped left to right/],
    [flip('y', 'b_3'), /looks the same when it is flipped upside down/],
    [flip('x', 'b_2', 'b_1'), /locked/i],
    [flip('x', 'b_9'), /no b_9/],
    [flip('x', 'b_4'), /kanban/],
    [flip('x', 'e_1'), /frames at the ends/],
  ] as const)
    expect(session.edit([edit])).toMatchObject({ message: expect.stringMatching(says) })
})
