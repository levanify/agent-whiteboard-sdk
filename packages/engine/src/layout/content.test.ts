import { expect, test } from 'vitest'
import { boards, contentMarks, isRefusal, scaleFor, scene, vector, type BoardEdit, type Refusal } from '../index.ts'
import { loadFonts } from '../drawing/fonts/font-book.ts'
import { textOfBytes } from '../xml/encoding.ts'
import { readFile } from 'node:fs/promises'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
const table = {
  edit: 'setBoardTable',
  id: 'b_1',
  columns: [
    { id: 'c_A', label: 'City', width: 100 },
    { id: 'c_B', label: 'Orders', width: 100 },
  ],
  rows: [
    { id: 'r_A', height: 30, cells: ['East', 12] },
    { id: 'r_B', height: 30, cells: ['West', -6] },
    { id: 'r_C', height: 30, cells: ['North', null] },
  ],
} satisfies BoardEdit
function sample(...edits: readonly BoardEdit[]) {
  let id = 0
  const session = boards.create('Data', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      linked: () => undefined,
      upload: () => undefined,
    }),
  })
  value(session.edit([{ edit: 'addFrame', label: 'Deliveries', x: 0, y: 0, width: 400, height: 240, clip: true }]))
  if (edits.length > 0) value(session.edit(edits))
  return session
}
function marks(...edits: readonly BoardEdit[]) {
  const [frame] = scene(sample(...edits).reader)
  if (frame === undefined) throw new Error('No frame')
  return contentMarks(frame) ?? []
}
const plot = (kind: 'column' | 'bar' | 'line') =>
  ({ edit: 'plotBoardTable', id: 'b_1', kind, labels: 'c_A', values: 'c_B' }) satisfies BoardEdit

test('a table shows its headings and cells', () => {
  const says = marks(table).flatMap((mark) => mark.text ?? [])
  expect(says).toEqual(['City', 'Orders', 'East', '12', 'West', '-6', 'North', ''])
})

test('columns rise above zero and hang below it, and an empty cell draws none', () => {
  const [up, down, ...rest] = marks(table, plot('column')).filter((mark) => mark.tag === 'rect')
  expect(rest).toEqual([])
  expect(Number(up?.at['height'])).toBeCloseTo(2 * Number(down?.at['height']))
  expect(Number(up?.at['y']) + Number(up?.at['height'])).toBeCloseTo(Number(down?.at['y']))
})

test('bars grow sideways, and a line leaves a gap at an empty cell', () => {
  const [up, down] = marks(table, plot('bar')).filter((mark) => mark.tag === 'rect')
  expect(Number(up?.at['width'])).toBeCloseTo(2 * Number(down?.at['width']))
  const drawn = marks(table, plot('line'))
  expect(drawn.filter((mark) => mark.tag === 'circle')).toHaveLength(2)
  expect(drawn.filter((mark) => mark.tag === 'polyline')).toHaveLength(1)
})

test('a scale covers zero in round steps', () => {
  expect(scaleFor([12, -6])).toEqual({ from: -10, to: 15, step: 5 })
  expect(scaleFor([0])).toEqual({ from: 0, to: 1, step: 1 })
  expect(scaleFor([0.03])).toMatchObject({ from: 0, step: 0.01 })
})

test('the SVG of a board holds its tables, charts and schedules', async () => {
  const fonts = await loadFonts((file) => readFile(new URL('../../fonts/' + file, import.meta.url)), ['Liberation Sans'])
  const svg = (...edits: readonly BoardEdit[]) =>
    textOfBytes(value(vector(sample(...edits).reader, { x: 0, y: 0, width: 400, height: 240 }, fonts)).bytes)
  expect(svg(table)).toContain('Orders')
  expect(svg(table, plot('line'))).toContain('<polyline')
  const tasks = [{ id: 'r_1', label: 'Build & test', start: '2026-07-01', end: '2026-07-03', lane: 0 }]
  expect(svg({ edit: 'setCalendar', id: 'b_1', calendar: { kind: 'standalone', tasks, links: [] } })).toContain('Build &amp; test')
})
