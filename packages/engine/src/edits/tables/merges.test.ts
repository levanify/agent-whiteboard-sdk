import { expect, test } from 'vitest'
import { type BoardEdit, contentMarks, find, scene, tableCsv } from '../../index.ts'
import { meanwhile, sheet, value } from './sheet.testing.ts'

const corner = (cell: string) => ({ column: `c_${cell[0]}`, row: `r_${cell.slice(1)}` })
const merge = (from: string, to: string): BoardEdit => ({
  edit: 'mergeBoardCells',
  id: 'b_t',
  from: corner(from),
  to: corner(to),
})
const start = [
  ['A1', 'B1', 'C1', 'D1'],
  ['A2', 'B2', null, 'D2'],
  ['A3', null, null, 'D3'],
  ['A4', 'B4', 'C4', 'D4'],
]
/** With B2:C3 merged, which says B2. */
const made = (...more: readonly BoardEdit[]) => sheet(start, merge('B2', 'C3'), ...more)

test('merged cells say all that they said, and a number stays one', () => {
  const words = sheet([
    ['Ana', 'Ben'],
    [null, 7],
    [null, '=B2*2'],
  ])
  words.edit(merge('B1', 'A1'), merge('A2', 'B2'), merge('A3', 'B3'))
  expect(words.merged()).toEqual(['A1:B1', 'A2:B2', 'A3:B3'])
  // A formula reads a merged cell by any of its places, and a sum counts it once.
  expect(words.seen()).toEqual([
    ['Ana Ben', null],
    [7, null],
    [14, null],
  ])
  words.edit({ edit: 'insertBoardColumn', id: 'b_t', label: 'Sum', cells: ['=SUM(A2:B3)', '=B2'] })
  expect(words.seen().map((row) => row[2])).toEqual([21, 7, null])
  words.edit({ edit: 'unmergeBoardCells', id: 'b_t', from: corner('A1'), to: corner('B2') })
  expect(words.merged()).toEqual(['A3:B3'])
  expect(words.seen()[0]).toEqual(['Ana Ben', null, 21])
})

const B2 = 'B2'
test.each<readonly [string, BoardEdit, readonly string[] | undefined, string | null | undefined]>([
  ['a row inside makes it higher', { edit: 'insertBoardRow', id: 'b_t', before: 'r_3' }, ['B2:C4'], undefined],
  ['a row above moves it down', { edit: 'insertBoardRow', id: 'b_t', before: 'r_2' }, ['B3:C4'], undefined],
  [
    'a column inside makes it wider',
    { edit: 'insertBoardColumn', id: 'b_t', label: 'New', before: 'c_C' },
    ['B2:D3'],
    undefined,
  ],
  ['without its last row it is flat', { edit: 'deleteBoardRow', id: 'b_t', row: 'r_3' }, ['B2:C2'], B2],
  ['without its first row it keeps its words', { edit: 'deleteBoardRow', id: 'b_t', row: 'r_2' }, ['B2:C2'], B2],
  [
    'without its first column it keeps its words',
    { edit: 'deleteBoardColumn', id: 'b_t', column: 'c_B' },
    ['B2:B3'],
    B2,
  ],
  [
    'a row moves from below to above',
    { edit: 'moveBoardRow', id: 'b_t', row: 'r_4', before: 'r_1' },
    ['B3:C4'],
    undefined,
  ],
  ['a column moves past it', { edit: 'moveBoardColumn', id: 'b_t', column: 'c_A', before: null }, ['A2:B3'], undefined],
  [
    'cells around it are pasted',
    {
      edit: 'fillBoardCells',
      id: 'b_t',
      row: 'r_1',
      column: 'c_A',
      values: [
        ['x', 'y'],
        ['z', 'w', null],
      ],
    },
    ['B2:C3'],
    'w',
  ],
  ['a larger block takes it in', merge('A1', 'C3'), ['A1:C3'], null],
  ['it is made separate', { edit: 'unmergeBoardCells', id: 'b_t', from: corner('C3') }, undefined, B2],
])('%s, and undo puts it back', (_, edit, merged, says) => {
  const one = made(),
    before = value(one.session.save())
  one.edit(edit)
  expect(one.merged()).toEqual(merged)
  if (says !== undefined) expect(one.seen()[1]?.[1]).toBe(says)
  value(one.session.undo())
  expect(value(one.session.save())).toEqual(before)
  value(one.session.redo())
  expect(one.merged()).toEqual(merged)
})

test.each<readonly [string, BoardEdit, string]>([
  ['one cell', merge('A1', 'A1'), 'Choose two cells or more to merge'],
  [
    'a part of a merged cell',
    merge('C3', 'D4'),
    'These cells hold a part of another merged cell. Choose all of it, or unmerge it first',
  ],
  [
    'to write under a merged cell',
    { edit: 'setBoardCell', id: 'b_t', ...corner('C3'), value: 'x' },
    'C3 is part of the merged cell B2. Write in B2 instead, or unmerge it first',
  ],
  [
    'to paste over a part of one',
    { edit: 'fillBoardCells', id: 'b_t', row: 'r_2', column: 'c_C', values: [['x']] },
    'C2 is part of the merged cell B2. Write in B2 instead, or unmerge it first',
  ],
  [
    'to move a row out of it',
    { edit: 'moveBoardRow', id: 'b_t', row: 'r_2', before: null },
    'Part of this row is merged with the row beside it. Unmerge those cells first',
  ],
  [
    'to move a row into it',
    { edit: 'moveBoardRow', id: 'b_t', row: 'r_1', before: 'r_3' },
    'Cells are merged across that place. Unmerge them first, or move the row elsewhere',
  ],
  [
    'to move a column into it',
    { edit: 'moveBoardColumn', id: 'b_t', column: 'c_D', before: 'c_C' },
    'Cells are merged across that place. Unmerge them first, or move the column elsewhere',
  ],
  [
    'to sort its rows',
    { edit: 'sortBoardRows', id: 'b_t', column: 'c_A' },
    'Some of these rows are merged with each other. Unmerge those cells first, then sort',
  ],
  [
    'to unmerge what is not merged',
    { edit: 'unmergeBoardCells', id: 'b_t', from: corner('A1') },
    'None of these cells is merged',
  ],
])('it says why it does not help %s', (_, edit, message) => {
  const one = made(),
    before = value(one.session.save())
  expect(one.refusal(edit)).toMatchObject({ refused: 'invalid', message })
  expect(value(one.session.save())).toEqual(before)
})
test('cells that are merged in one row are sorted with it', () => {
  const one = sheet(
    [
      ['b', 1, null],
      ['c', 2, 5],
      ['a', 3, null],
      [null, 9, null],
    ],
    merge('B1', 'C1'),
  )
  one.edit({ edit: 'sortBoardRows', id: 'b_t', column: 'c_A' })
  expect(one.seen().map(([name]) => name)).toEqual(['a', 'b', 'c', null])
  expect(one.merged()).toEqual(['B2:C2'])
})

test('nobody loses words when one merges cells while another writes in one of them', () => {
  const write = { edit: 'setBoardCell', id: 'b_t', row: 'r_1', column: 'c_B', value: 'Mine' }
  const { result } = meanwhile(sheet([['East', null]]), merge('A1', 'B1'), write)
  expect(result).toMatchObject({ refusal: { refused: 'changed_since' } })
  const other = meanwhile(
    sheet([
      ['East', null],
      [null, null],
    ]),
    merge('A1', 'B1'),
    {
      ...write,
      row: 'r_2',
    },
  )
  expect(other.seen()).toEqual([
    ['East', null],
    [null, 'Mine'],
  ])
})

const placed = (one: ReturnType<typeof sheet>) => {
  const frame = scene(one.reader()).find(({ id }) => id.endsWith('_t'))
  if (frame === undefined) throw new Error('No table')
  return frame
}
test('no line goes through a merged cell, and its words stand in the middle of it', () => {
  const one = made(),
    marks = contentMarks(placed(one)) ?? []
  const lines = marks.flatMap(({ tag, at }) =>
    tag === 'line' ? [[at['x1'], at['y1'], at['x2'], at['y2']].map(Number) as [number, number, number, number]] : [],
  )
  // It lies from 100 to 300 across and from 58 to 118 down.
  const through = lines.filter(([x1, y1, x2, y2]) =>
    x1 === x2 ? x1 > 100 && x1 < 300 && y1 < 118 && y2 > 58 : y1 > 58 && y1 < 118 && x1 < 300 && x2 > 100,
  )
  expect(through).toEqual([])
  expect(lines.filter(([x1, , x2]) => x1 === 200 && x2 === 200)).toEqual([
    [200, 0, 200, 58],
    [200, 118, 200, 148],
  ])
  expect(marks.find(({ text }) => text === 'B2')?.at).toMatchObject({ x: 108, y: 92 })
  const plain = contentMarks(placed(sheet(start))) ?? []
  expect(plain.filter(({ tag }) => tag === 'line')).toHaveLength(9)
  expect(find(one.reader(), { text: 'B2' })[0]?.box).toMatchObject({ width: 200, height: 60 })
})
test('a file for a spreadsheet has the words of a merged cell once', () => {
  expect(tableCsv(made().table()).split('\r\n')[2]).toBe('A2,B2,,D2')
})
test('a chart says the merged name for each of its rows', () => {
  const one = sheet(
    [
      ['East', 'Q1', 10],
      [null, 'Q2', 20],
      ['West', 'Q1', 5],
    ],
    merge('A1', 'A2'),
  )
  one.edit({ edit: 'addChart', id: 'b_c', table: 'b_t', kind: 'column', labels: 'c_A', values: 'c_C' })
  const chart = scene(one.reader()).find(({ id }) => id.endsWith('_c')),
    texts = (chart && contentMarks(chart))?.flatMap(({ text }) => text ?? []) ?? []
  expect(texts.filter((text) => text === 'East')).toHaveLength(2)
})
test('a whole table can come with merged cells, but not with ones that make no sense', () => {
  const table = (merges: readonly { row: string; column: string; toRow: string; toColumn: string }[]) =>
    ({
      edit: 'setBoardTable',
      id: 'b_t',
      columns: [
        { id: 'c_A', label: 'A', width: 100 },
        { id: 'c_B', label: 'B', width: 100 },
      ],
      rows: [{ id: 'r_1', height: 30, cells: ['=1+1', null] }],
      merges: [...merges],
    }) satisfies BoardEdit
  const one = sheet([['x']])
  one.edit(table([{ row: 'r_1', column: 'c_A', toRow: 'r_1', toColumn: 'c_B' }]))
  expect([one.merged(), one.seen()]).toEqual([['A1:B1'], [[2, null]]])
  for (const [column, toColumn] of [
    ['c_B', 'c_A'],
    ['c_A', 'c_A'],
    ['c_A', 'c_Z'],
  ] as const)
    expect(one.refusal(table([{ row: 'r_1', column, toRow: 'r_1', toColumn }]))?.message).toMatch(
      /^Merged cells are whole/,
    )
})
