import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { loadFonts } from '../../drawing/fonts/font-book.ts'
import {
  type BoardEdit,
  type BoardReader,
  boards,
  checkBoard,
  cssFont,
  isRefusal,
  preview,
  type Refusal,
  themeNames,
  themes,
  vector,
} from '../../index.ts'
import { mustBe } from '../../kernel/define/read-as.ts'
import { contentMarks } from '../../layout/content.ts'
import { paletteOf } from '../../layout/palette.ts'
import { contrastOf } from '../../model/contrast.ts'
import { scene } from '../../model/frame.ts'
import { firstStyle, fontNames, style } from '../../model/style.ts'
import { textOfBytes } from '../../xml/encoding.ts'

function value<T>(result: T | Refusal | undefined): T {
  if (result === undefined) throw new Error('Nothing there')
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
function sample(...edits: readonly BoardEdit[]) {
  let id = 100
  const session = boards.create('Inside', {
    context: () => ({
      ids: { next: () => String(++id) },
      author: 'u_1',
      now: '2026-01-01T00:00:00Z',
      upload: () => undefined,
    }),
  })
  for (const edit of edits) value(session.edit([edit]))
  return session
}
const fonts = await loadFonts((file) => readFile(new URL(`../../../fonts/${file}`, import.meta.url)))
const box = (id: string, x: number) =>
  ({ edit: 'addFrame', id, x, y: 0, width: 300, height: 200, label: 'Plan', clip: true }) satisfies BoardEdit
const things = [
  box('b_table', 0),
  {
    edit: 'setBoardTable',
    id: 'b_table',
    columns: [
      { id: 'c_1', label: 'City', width: 90 },
      { id: 'c_2', label: 'Orders', width: 90 },
      { id: 'c_3', label: 'Returns', width: 90 },
    ],
    rows: [
      { id: 'r_1', height: 28, cells: ['East', 12, 3] },
      { id: 'r_2', height: 28, cells: ['West', 30, 4] },
    ],
  },
  { edit: 'styleBoardCells', id: 'b_table', from: { row: 'r_1', column: 'c_1' }, fill: '#ffc9b0' },
  {
    ...{ edit: 'addChart', id: 'b_chart', table: 'b_table', kind: 'column', values: ['c_2', 'c_3'], x: 400, y: 0 },
    colours: [{ column: 'c_3', colour: '#c22f2f' }],
  },
  box('b_plan', 1000),
  {
    edit: 'setCalendar',
    id: 'b_plan',
    calendar: {
      kind: 'standalone',
      tasks: [{ id: 'r_1', label: 'Build', start: '2026-07-01', end: '2026-07-03', lane: 0 }],
      links: [],
    },
  },
  box('b_map', 1400),
  { edit: 'addBranch', id: 'b_map', parent: null, position: 0, label: 'Task' },
] as readonly BoardEdit[]
const ocean = { edit: 'setTheme', theme: 'ocean' } as const
const placed = (state: BoardReader, id: string) => value(scene(state).find((frame) => frame.id === id))
const drawn = (state: BoardReader, id: string) => JSON.stringify(contentMarks(placed(state, id), '2020-01-01'))
const svgOf = (state: BoardReader) =>
  textOfBytes(value(vector(state, { x: -50, y: -50, width: 2200, height: 500 }, fonts)).bytes)

test('a theme reaches tables, charts, schedules and mind maps, and one undo takes it back', () => {
  const session = sample(...things),
    before = svgOf(value(session.reader)),
    { line, text } = themes.ocean
  value(session.edit([ocean]))
  const state = value(session.reader)
  for (const id of ['b_table', 'b_chart', 'b_plan']) {
    expect(drawn(state, id), id).toContain(text)
    expect(drawn(state, id), id).toContain(cssFont({ font: 'Calibri' }))
    expect(drawn(state, id), id).not.toMatch(/#(?:192738|eef2f7|257de0|cfe0fb|d5dce4)/)
  }
  expect(drawn(state, 'b_chart')).toContain(line)
  expect(drawn(state, 'b_plan')).toContain(line)
  const svg = svgOf(state)
  expect(svg).not.toMatch(/#(?:192738|eef2f7|257de0|cfe0fb|d5dce4|496581|e3eef7)/)
  expect(preview(state)).toContain(line)
  value(session.undo())
  expect(svgOf(value(session.reader))).toBe(before)
})
test('cells and series that somebody coloured keep their colour in a theme', () => {
  const state = value(sample(...things, ocean).reader)
  expect(drawn(state, 'b_table')).toContain('#ffc9b0')
  expect(drawn(state, 'b_chart')).toContain('#c22f2f')
})
test('new tables, charts, schedules and mind maps on a board with a theme follow it', () => {
  const later = svgOf(value(sample(ocean, ...things).reader))
  expect(later).toBe(svgOf(value(sample(...things, ocean).reader)))
})
test('without a theme they look as they did, and so do locked ones on a board with one', () => {
  const plain = value(sample(...things).reader),
    locked = value(sample(...things, { edit: 'lockFrame', id: 'b_table', locked: true }, ocean).reader)
  expect(drawn(plain, 'b_table')).toContain('#eef2f7')
  expect(drawn(plain, 'b_plan')).toContain('#cfe0fb')
  expect(drawn(locked, 'b_table')).toBe(drawn(plain, 'b_table'))
})
test('a chart keeps the colour of a series when its columns change, and drops it with the column', () => {
  const session = sample(...things),
    plotOf = () => placed(value(session.reader), 'b_chart').chart?.plot
  value(session.edit([{ edit: 'setChart', id: 'b_chart', kind: 'line' }]))
  expect(plotOf()?.colours).toEqual([{ column: 'c_3', colour: '#c22f2f' }])
  expect(
    session.edit([{ edit: 'setChart', id: 'b_chart', colours: [{ column: 'c_2', colour: 'red' }] }]),
  ).toMatchObject({ message: expect.stringMatching(/red is not a colour/) })
  value(session.edit([{ edit: 'setChart', id: 'b_chart', values: ['c_2'] }]))
  expect(plotOf()?.colours).toBeUndefined()
  value(session.undo())
  expect(plotOf()?.colours).toHaveLength(1)
  value(session.edit([{ edit: 'setChart', id: 'b_chart', colours: null }]))
  expect(plotOf()?.colours).toBeUndefined()
})
test('the words in a table have the colour of its text, and are turned round on a cell of a dark colour', () => {
  const state = value(
    sample(
      ...things,
      { edit: 'restyleFrames', ids: ['b_table'], set: { colour: '#7a1f1f' } },
      { edit: 'styleBoardCells', id: 'b_table', from: { row: 'r_2', column: 'c_1' }, fill: '#102040' },
    ).reader,
  )
  const marks = value(contentMarks(placed(state, 'b_table'))),
    fillOf = (says: string) => marks.find((mark) => mark.text === says)?.at['fill']
  expect(fillOf('East')).toBe('#7a1f1f')
  expect(fillOf('West')).toBe('#ffffff')
})
test('in every theme all that is inside can be read, and neighbours in a chart can be told apart', () => {
  for (const theme of themeNames) {
    const { text, paper } = themes[theme],
      look = paletteOf(mustBe(style, firstStyle('rect', themes[theme])))
    for (const fill of [look.heading, look.bar.fill, look.branch.fill, paper])
      expect(contrastOf(text, fill), `${theme} ${fill}`).toBeGreaterThanOrEqual(4.5)
    expect(contrastOf(look.soft, paper), theme).toBeGreaterThanOrEqual(4.5)
    expect(contrastOf(look.accent, paper), theme).toBeGreaterThanOrEqual(3)
    expect(new Set(look.series).size).toBe(8)
    const state = value(sample(...things, { edit: 'setTheme', theme }).reader)
    expect(checkBoard(state, fonts).filter(({ fault }) => fault === 'contrast')).toEqual([])
  }
})
test('letters of every font take no more room than contents leave for them', () => {
  const words = ['Quarterly revenue', 'Orders', '12,345.67', 'Customer success', 'Total', 'West', 'Launch plan 2026']
  for (const font of fontNames)
    for (const bold of [false, true])
      for (const text of words) {
        const wide = (family: string) => fonts.width(text, { family, bold, italic: false })
        expect(wide(font) * paletteOf({ font }).scale, `${font} ${text}`).toBeLessThanOrEqual(wide('Arial') * 1.03)
      }
})
