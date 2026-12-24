import { readFile } from 'node:fs/promises'
import { beforeAll, expect, test } from 'vitest'
import { type FontBook, loadFonts } from '../../drawing/fonts/font-book.ts'
import { type BoardEdit, boards, deletionOf, describeBoard, freshIds, groupOf, scene, vector } from '../../index.ts'
import { isRefusal, type Refusal } from '../../kernel/define/refusal.ts'
import { chartIn } from '../../layout/content.ts'
import type { Frame } from '../../model/frame.ts'
import { textOfBytes } from '../../xml/encoding.ts'

let fonts: FontBook
beforeAll(async () => {
  fonts = await loadFonts((file) => readFile(new URL('../../../fonts/' + file, import.meta.url)))
})
function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
const table = {
  columns: [
    { id: 'c_1', label: 'City', width: 100 },
    { id: 'c_2', label: 'Orders', width: 80 },
  ],
  rows: [
    { id: 'r_1', height: 30, cells: ['East', 12] },
    { id: 'r_2', height: 30, cells: ['West', -6] },
  ],
}
let id = 0
const host = {
  context: () => ({
    ids: { next: () => `x${++id}` },
    author: 'u_1',
    now: '2026-01-01T00:00:00Z',
    upload: () => undefined,
  }),
}
/** A table, a chart that follows it, a kanban with two cards, a loose card, a schedule and a box. */
function sample() {
  const session = boards.create('Work', host)
  const box = (key: string, y: number) =>
    ({ edit: 'addFrame', id: key, x: 0, y, width: 300, height: 120, label: key, clip: true }) as const
  value(
    session.edit([
      box('b_table', 0),
      { edit: 'setBoardTable', id: 'b_table', ...table },
      { edit: 'addChart', id: 'b_chart', table: 'b_table', kind: 'column', x: 400, y: 0 },
      {
        edit: 'addKanban',
        id: 'b_k',
        x: 0,
        y: 500,
        title: 'Work',
        columns: [
          { id: 'b_todo', title: 'To do' },
          { id: 'b_done', title: 'Done' },
        ],
      },
      { edit: 'addCard', id: 'b_a', column: 'b_todo', title: 'Alpha' },
      { edit: 'addCard', id: 'b_b', column: 'b_todo', title: 'Beta' },
      { edit: 'addCard', id: 'b_loose', x: 1000, y: 0, title: 'Loose', tags: ['docs'] },
      box('b_plan', 200),
      {
        edit: 'setCalendar',
        id: 'b_plan',
        calendar: {
          kind: 'standalone',
          tasks: [{ id: 'r_1', label: 'Draft', start: '2026-01-02', end: '2026-01-05', lane: 0 }],
          links: [],
        },
      },
      box('b_box', 1200),
    ]),
  )
  const reader = () => {
    if (session.reader === undefined) throw new Error('No board')
    return session.reader
  }
  const frame = (key: string): Frame => {
    const found = [...reader().frames.values()].find((one) => one.id === key)
    if (found === undefined) throw new Error(`No ${key}`)
    return found
  }
  const undoable = (...edits: readonly BoardEdit[]) => {
    const all = () => {
      const { frames, connectors } = describeBoard(reader())
      return { frames, connectors }
    }
    const before = all()
    value(session.edit(edits))
    const after = all()
    value(session.undo())
    expect(all()).toEqual(before)
    value(session.redo())
    expect(all()).toEqual(after)
  }
  const svg = () =>
    textOfBytes(value(vector(session.reader, { x: -20, y: -40, width: 1500, height: 1500 }, fonts)).bytes)
  return { session, reader, frame, undoable, svg }
}
const work = ['b_table', 'b_chart', 'b_k', 'b_todo', 'b_a', 'b_loose', 'b_plan']

test('tables, charts, schedules, cards and kanbans show what they hold under any fill, border and opacity', () => {
  const { undoable, svg } = sample()
  const words = ['City', 'East', 'Work', 'To do', 'Alpha', 'Loose', 'docs', 'Draft']
  const bars = (text: string) => text.match(/<(rect|path|line|circle)\b/g)?.length ?? 0
  const plain = svg()
  for (const word of words) expect(plain).toContain(word)
  undoable({
    edit: 'restyleFrames',
    ids: work,
    set: { fill: '#c4dcfb', borderColour: '#c22f2f', borderWidth: 4, dash: 'dashed', opacity: 0.5 },
  })
  const styled = svg()
  for (const word of words) expect(styled).toContain(word)
  expect(bars(styled)).toBeGreaterThanOrEqual(bars(plain))
  expect(styled.match(/opacity="0.5"/g)?.length).toBeGreaterThanOrEqual(work.length)
  expect(styled).toContain('#c4dcfb')
  undoable({ edit: 'restyleFrames', ids: work, set: { preset: 'rounded' } })
  for (const word of words) expect(svg()).toContain(word)
})
test('a shape that cannot hold a table, a card or a kanban is refused with the reason', () => {
  const { session } = sample()
  const before = session.save()
  for (const [id, name] of Object.entries({ b_table: 'table', b_chart: 'chart', b_a: 'card', b_k: 'kanban' })) {
    expect(session.edit([{ edit: 'restyleFrames', ids: ['b_box', id], set: { preset: 'section' } }])).toMatchObject({
      refused: 'invalid',
      message: expect.stringContaining(`(${id}) is a ${name}. Its shape can only be rect or rounded`),
    })
    const look = { fill: '#ffffff', colour: '#112233', size: 14, bold: false, italic: false }
    expect(session.edit([{ edit: 'styleFrame', id, preset: 'star', ...look }])).toMatchObject({ refused: 'invalid' })
  }
  expect(session.save()).toEqual(before)
  value(session.edit([{ edit: 'restyleFrames', ids: ['b_box'], set: { preset: 'star' } }]))
})

test('connectors join cards and charts, also with a loose end, and go when a frame they join is deleted', () => {
  const { session, reader, undoable } = sample()
  undoable(
    { edit: 'connectFrames', from: { id: 'b_a' }, to: { id: 'b_chart' }, label: 'feeds' },
    { edit: 'connectFrames', from: { id: 'b_chart' }, to: { x: 900, y: 400 }, label: 'loose' },
    { edit: 'connectFrames', from: { x: 1200, y: 400 }, to: { id: 'b_loose' }, label: 'from nowhere' },
    { edit: 'connectFrames', from: { x: 0, y: 1400 }, to: { x: 300, y: 1400 }, label: 'free' },
  )
  const labels = () => [...reader().edges.values()].map((edge) => edge.label).sort()
  const path = () => describeBoard(reader()).connectors.map(({ noRoute }) => noRoute)
  expect(path()).toEqual([undefined, undefined, undefined, undefined])
  value(session.edit([{ edit: 'moveCard', id: 'b_a', column: 'b_done' }]))
  expect(path()[0]).toBeUndefined()
  undoable(...deletionOf(reader(), 'b_chart'))
  expect(labels()).toEqual(['free', 'from nowhere'])
  undoable(...deletionOf(reader(), 'b_loose'))
  expect(labels()).toEqual(['free'])
  value(session.undo())
  value(session.undo())
  undoable(...deletionOf(reader(), 'b_a'))
  expect(labels()).toEqual(['free', 'from nowhere', 'loose'])
  undoable({ edit: 'connectFrames', from: { id: 'b_b' }, to: { x: 5, y: 5 }, label: 'b' })
  undoable(...deletionOf(reader(), 'b_k'))
  expect(labels()).toEqual(['free', 'from nowhere', 'loose'])
})

test('a copied chart follows the copy of its table, or its old table, or takes the numbers to another board', () => {
  const { session, frame, reader } = sample()
  let turn = 0
  const copied = (ids: readonly string[], to?: ReturnType<typeof reader>) => {
    const group = groupOf(reader(), ids)
    if (group === undefined) throw new Error('Nothing to copy')
    return value(freshIds(group, () => `new${++turn}`, to)).frames
  }
  const [newTable, chart] = copied(['b_table', 'b_chart'])
  expect(chart?.chart).toEqual({ ...frame('b_chart').chart, table: newTable?.id })
  expect(copied(['b_chart'], reader())[0]?.chart).toEqual(frame('b_chart').chart)
  // The other board has something else under the ID of the table.
  const other = value(boards.open(value(boards.create('Other', host).save()), host))
  value(
    other.edit([
      { edit: 'addFrame', id: 'b_table', x: 0, y: 0, width: 90, height: 90, label: 'Not a table', clip: true },
    ]),
  )
  const [alone] = copied(['b_chart'], other.reader)
  if (alone === undefined) throw new Error('No chart')
  expect(alone.chart).toBeUndefined()
  expect(alone.matrix?.rows.map((row) => row.cells)).toEqual(table.rows.map((row) => row.cells))
  const source = scene(reader()).find((one) => String(one.id) === 'b_chart')
  if (source === undefined) throw new Error('No chart')
  expect(chartIn(alone)?.marks).toEqual(chartIn(source)?.marks)

  const before = session.save()
  value(session.edit([{ edit: 'duplicateFrames', ids: ['b_chart'], x: 0, y: 2000 }]))
  expect([...reader().frames.values()].at(-1)?.chart?.table).toBe('b_table')
  value(session.undo())
  value(session.edit([{ edit: 'duplicateFrames', ids: ['b_chart', 'b_table'], x: 0, y: 2000 }]))
  expect([...reader().frames.values()].at(-1)?.chart?.table).not.toBe('b_table')
  value(session.undo())
  expect(session.save()).toEqual(before)
})
test('a card copied without its column keeps the status, and other frames are copied as they are', () => {
  const { frame, reader } = sample()
  const copied = (...ids: string[]) => groupOf(reader(), ids)?.frames
  expect(copied('b_a')?.[0]?.card).toEqual({ status: 'To do' })
  expect(copied('b_k')).toEqual(['b_k', 'b_todo', 'b_a', 'b_b', 'b_done'].map(frame))
  for (const id of ['b_table', 'b_loose', 'b_box']) expect(copied(id)).toEqual([frame(id)])
})
