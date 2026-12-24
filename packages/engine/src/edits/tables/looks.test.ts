import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { loadFonts } from '../../drawing/fonts/font-book.ts'
import { type BoardEdit, checkBoard, contentMarks, describeBoard, scene } from '../../index.ts'
import { meanwhile, type Sheet, sheet, value } from './sheet.testing.ts'

const cells = [
  ['East', 12, 3],
  ['West', 6, 1],
  ['Total', 18, 4],
]
const at = (from: string, to = from) => {
  const corner = (name: string) => ({ row: `r_${name[1]}`, column: `c_${name[0]}` })
  return { edit: 'styleBoardCells', id: 'b_t', from: corner(from), to: corner(to) } as const
}
const marks = ({ session }: Sheet) => {
  const frame = scene(session.reader).find(({ id }) => id.endsWith('_t'))
  return (frame && contentMarks(frame)) ?? []
}
const said = (made: Sheet, text: string) => marks(made).find((mark) => mark.text === text)?.at
/** The lines that somebody chose, with where they go. */
const chosen = (made: Sheet) =>
  marks(made)
    .filter(({ tag, at }) => tag === 'line' && at['stroke-width'] !== undefined)
    .map(({ at }) => [at['x1'], at['y1'], at['x2'], at['y2'], at['stroke']].join(' '))
const lookOf = (made: Sheet, name: string) =>
  made.table().rows[Number(name[1]) - 1]?.looks?.find(({ column }) => column === `c_${name[0]}`)

const changes: readonly (readonly [string, BoardEdit, (made: Sheet) => void])[] = [
  [
    'gives letters a colour, a slant and a line under them',
    { ...at('A1'), colour: '#b42318', italic: true, underline: true },
    (made) =>
      expect(said(made, 'East')).toMatchObject({
        ...{ fill: '#b42318', 'font-style': 'italic', 'text-decoration': 'underline' },
      }),
  ],
  [
    'makes letters larger, and the row and the frame with them',
    { ...at('A1'), size: 36 },
    (made) => {
      expect(said(made, 'East')).toMatchObject({ 'font-size': 36 })
      expect(made.table().rows.map(({ height }) => height)).toEqual([52, 30, 30])
      expect(scene(made.session.reader)[0]).toMatchObject({ height: 222 })
    },
  ],
  [
    'puts text at the top or the bottom of its cell',
    { ...at('A1'), vertical: 'top' },
    (made) => {
      const middle = Number(said(made, '12')?.['y'])
      expect(Number(said(made, 'East')?.['y'])).toBeLessThan(middle)
      made.edit({ ...at('A1'), vertical: 'bottom' })
      expect(Number(said(made, 'East')?.['y'])).toBeGreaterThan(middle)
      made.edit({ ...at('A1'), vertical: 'top' })
    },
  ],
  [
    'draws a border around a block and not in it',
    { ...at('A1', 'B2'), borders: 'outer', borderColour: '#ff0000' },
    (made) =>
      expect(chosen(made).toSorted()).toEqual(
        ['0 28 200 28 #ff0000', '0 88 200 88 #ff0000', '0 28 0 88 #ff0000', '200 28 200 88 #ff0000'].toSorted(),
      ),
  ],
  [
    'draws borders around each cell in the colour of the letters',
    { ...at('A1', 'B1'), borders: 'all' },
    (made) => {
      expect(chosen(made)).toHaveLength(5)
      expect(chosen(made).every((line) => line.endsWith('#192738'))).toBe(true)
    },
  ],
  [
    'takes the lines out of a block',
    { ...at('A1', 'C3'), borders: 'none' },
    (made) => expect(marks(made).filter(({ tag }) => tag === 'line').length).toBe(3),
  ],
  [
    'makes columns equally wide and keeps the others',
    { ...at('A1', 'B1'), equalWidths: true },
    (made) => expect(made.table().columns.map(({ width }) => width)).toEqual([100, 100, 100]),
  ],
  [
    'shows the first column as names, the last row as totals and stripes',
    { edit: 'setBoardTable', id: 'b_t', headingColumn: true, footer: true, stripes: true },
    (made) => {
      for (const name of ['East', 'West', 'Total', '18', '4'])
        expect(said(made, name)).toMatchObject({ 'font-weight': 'bold' })
      expect(said(made, '12')).not.toHaveProperty('font-weight')
      const fills = marks(made).flatMap(({ tag, at }) =>
        tag === 'rect' && at['x'] === 100 ? [at['y'], at['fill']] : [],
      )
      // Stripes are lighter than names and totals.
      expect(fills).toHaveLength(4)
      expect(fills[1]).not.toBe(fills[3])
      expect(made.seen()).toEqual(cells)
    },
  ],
  [
    'hides the column names without a new table',
    { edit: 'setBoardTable', id: 'b_t', heading: false },
    (made) => {
      expect(made.table().heading).toBe(false)
      expect(scene(made.session.reader)[0]).toMatchObject({ height: 172 })
    },
  ],
]
test.each(changes)('%s, and undo puts it back', (_says, edit, check) => {
  const made = sheet(cells),
    before = value(made.session.save())
  made.edit(edit)
  check(made)
  while (value(made.session.save()).length !== before.length || made.table().rows.some(({ looks }) => looks)) {
    value(made.session.undo())
  }
  expect(value(made.session.save())).toEqual(before)
})

test('a border belongs to the cells on both of its sides, and the last one counts', () => {
  const made = sheet(cells, { ...at('A1'), borders: 'all', borderColour: '#ff0000' })
  made.edit({ ...at('B1'), borders: 'all', borderColour: '#0000ff' })
  expect(chosen(made)).toContain('100 28 100 58 #0000ff')
  expect(chosen(made)).not.toContain('100 28 100 58 #ff0000')
  made.edit({ ...at('A1', 'B1'), borders: null })
  expect(chosen(made)).toEqual([])
  expect(made.table().rows[0]).not.toHaveProperty('looks')
})

test('a merged cell has its border around all of it', () => {
  const made = sheet([
    ['a', 'b'],
    [null, 'c'],
  ])
  made.edit({
    edit: 'mergeBoardCells',
    id: 'b_t',
    from: { row: 'r_1', column: 'c_A' },
    to: { row: 'r_2', column: 'c_A' },
  })
  made.edit({ ...at('A1'), borders: 'outer', borderColour: '#ff0000' })
  expect(chosen(made).toSorted()).toEqual(
    ['0 28 100 28 #ff0000', '0 88 100 88 #ff0000', '0 28 0 88 #ff0000', '100 28 100 88 #ff0000'].toSorted(),
  )
})

test('rows are made equally high within their block', () => {
  const made = sheet(cells, { edit: 'resizeBoardRow', id: 'b_t', row: 'r_1', height: 70 })
  made.edit({ ...at('A1', 'A2'), equalHeights: true })
  expect(made.table().rows.map(({ height }) => height)).toEqual([50, 50, 30])
})

test('what looks as usual is not saved', () => {
  const made = sheet(cells, { ...at('A1'), italic: true, size: 20, vertical: 'top', colour: '#b42318' })
  expect(lookOf(made, 'A1')).toEqual({ column: 'c_A', italic: true, size: 20, vertical: 'top', colour: '#b42318' })
  made.edit({ ...at('A1'), italic: false, size: 12, vertical: 'middle', colour: null })
  expect(made.table().rows[0]).not.toHaveProperty('looks')
  made.edit({ edit: 'setBoardTable', id: 'b_t', stripes: true, footer: true })
  made.edit({ edit: 'setBoardTable', id: 'b_t', stripes: false })
  expect(made.table()).toMatchObject({ footer: true })
  expect(made.table()).not.toHaveProperty('stripes')
})

test('looks come with a whole new table, and agents read them back', () => {
  const made = sheet(cells)
  const lines = { top: '#ff0000', bottom: 'none' }
  made.edit({
    ...{ edit: 'setBoardTable', id: 'b_t', stripes: true },
    columns: [{ id: 'c_1', label: 'City', width: 90 }],
    rows: [{ id: 'r_1', height: 24, cells: ['East'], looks: [{ column: 'c_1', italic: true, lines }] }],
  })
  const read = describeBoard(made.reader()).frames[0]?.table
  expect(read).toMatchObject({ stripes: true, rows: [{ looks: [{ column: 'c_1', italic: true, lines }] }] })
})

test('says what is wrong with a look', () => {
  const made = sheet(cells)
  expect(made.refusal({ ...at('A1'), borderColour: '#ff0000' })?.message).toContain('borders "all" or "outer"')
  expect(made.refusal({ ...at('A1'), size: 200 })).toMatchObject({ refused: 'invalid' })
  expect(
    made.refusal({ edit: 'setBoardTable', id: 'b_t', columns: [{ id: 'c_1', label: 'City', width: 90 }] })?.message,
  ).toContain('Give the columns and the rows')
  const row = { id: 'r_1', height: 24, cells: ['East'], looks: [{ column: 'c_1', size: 3 }] }
  expect(
    made.refusal({ edit: 'setBoardTable', id: 'b_t', columns: [{ id: 'c_1', label: 'City', width: 90 }], rows: [row] })
      ?.message,
  ).toBe('Letters in a table are 8 to 72 large')
  made.edit({ edit: 'addFrame', id: 'b_2', x: 0, y: 500, width: 100, height: 60, label: 'Plain' })
  expect(made.refusal({ edit: 'setBoardTable', id: 'b_2', stripes: true })?.message).toContain('has no table')
})

test('two people change different looks of a table at once, and not the same one', () => {
  const whole = (part: object) => ({ edit: 'setBoardTable', id: 'b_t', ...part })
  expect(meanwhile(sheet(cells), whole({ stripes: true }), whole({ footer: true })).result).not.toHaveProperty(
    'refusal',
  )
  expect(meanwhile(sheet(cells), { ...at('A1'), italic: true }, { ...at('B2'), size: 20 }).result).not.toHaveProperty(
    'refusal',
  )
  expect(meanwhile(sheet(cells), { ...at('A1'), size: 16 }, { ...at('A1'), size: 20 }).result).toMatchObject({
    refusal: { refused: 'changed_since' },
  })
})

test('a check finds letters that can hardly be read on their cell', async () => {
  const fonts = await loadFonts((file) => readFile(new URL(`../../../fonts/${file}`, import.meta.url)))
  const made = sheet(cells, { ...at('A1'), colour: '#ffffff' })
  expect(
    checkBoard(made.reader(), fonts)
      .map(({ says }) => says)
      .join(),
  ).toContain('r_1/c_A')
  made.edit({ ...at('A1'), fill: '#192738' })
  expect(
    checkBoard(made.reader(), fonts)
      .map(({ says }) => says)
      .join(),
  ).not.toContain('r_1/c_A')
})
