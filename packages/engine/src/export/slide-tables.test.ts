import { expect, test } from 'vitest'
import type { BoardEdit } from '../index.ts'
import { attribute, childrenOf, type Element } from '../xml/element.ts'
import { boardOf, every, frame, only, orders, slideOf, value } from './export.testing.ts'

test('a table on a slide has the fill, bold text and alignment of its cells', async () => {
  const cells = { edit: 'styleBoardCells', id: 'b_table', from: { row: 'r_0', column: 'c_0' } } as const
  const { slide } = await slideOf(boardOf([...orders, { ...cells, fill: '#ffe27a', bold: true, align: 'center' }]))
  const [city, , east, plan] = every(slide, 'a:tc')
  const lookOf = (cell: Element | undefined) => ({
    fill: childrenOf(childrenOf(cell, 'a:tcPr')[0], 'a:solidFill').flatMap((one) => every(one, 'a:srgbClr'))[0]
      ?.attributes.val,
    bold: only(value(cell), 'a:rPr').b,
    align: only(value(cell), 'a:pPr').algn,
  })
  expect([city, east, plan].map(lookOf)).toEqual([
    { fill: 'EEF2F7', bold: '1', align: 'l' },
    { fill: 'FFE27A', bold: '1', align: 'ctr' },
    { fill: undefined, bold: '0', align: 'r' },
  ])
})

test('a table on a slide has the letters, borders and names of its cells', async () => {
  const first = { edit: 'styleBoardCells', id: 'b_table', from: { row: 'r_0', column: 'c_0' } } as const
  const { slide } = await slideOf(
    boardOf([
      ...orders,
      { ...first, colour: '#b42318', italic: true, underline: true, size: 18, vertical: 'top' },
      { ...first, borders: 'outer', borderColour: '#1c4fa8' },
      { edit: 'setBoardTable', id: 'b_table', headingColumn: true, footer: true, stripes: true },
    ]),
  )
  expect(only(slide, 'a:tblPr')).toMatchObject({ firstRow: '1', firstCol: '1', lastRow: '1', bandRow: '1' })
  const [, , east, plan] = every(slide, 'a:tc')
  const letters = only(value(east), 'a:rPr'),
    sides = childrenOf(value(east), 'a:tcPr')[0]
  expect(letters).toMatchObject({ i: '1', u: 'sng', b: '1' })
  expect(every(value(east), 'a:srgbClr').map(({ attributes }) => attributes.val)).toContain('B42318')
  expect(sides?.attributes.anchor).toBe('t')
  const colourOf = (cell: Element | undefined, side: string) =>
    every(value(childrenOf(childrenOf(cell, 'a:tcPr')[0], side)[0]), 'a:srgbClr')[0]?.attributes.val
  expect(['a:lnL', 'a:lnR', 'a:lnT', 'a:lnB'].map((side) => colourOf(east, side))).toEqual(Array(4).fill('1C4FA8'))
  // The cell beside it has the same line on that side.
  expect(colourOf(plan, 'a:lnL')).toBe('1C4FA8')
  expect(colourOf(plan, 'a:lnR')).not.toBe('1C4FA8')
})

test('the strip under a filtered table is inside the border of its frame', async () => {
  const { slide, leftOut } = await slideOf(
    boardOf([...orders, { edit: 'filterBoardTable', id: 'b_table', column: 'c_0', test: 'is', value: 'nothing here' }]),
  )
  const line = (cell: Element | undefined, side: string) =>
    attribute(value(childrenOf(childrenOf(cell, 'a:tcPr')[0], side)[0]), 'w')
  const cells = every(slide, 'a:tc'),
    strip = every(value(every(slide, 'a:tr').at(-1)), 'a:tc')[0]
  expect(every(value(strip), 'a:t').length).toBeGreaterThan(0)
  expect(line(strip, 'a:lnB')).toBe(line(cells[0], 'a:lnT'))
  expect(line(strip, 'a:lnR')).toBe(line(strip, 'a:lnL'))
  expect(leftOut.join()).toContain('Rows that a filter takes out of sight')
})

test('a table on a slide has its merged cells and the results of its formulas', async () => {
  const { slide } = await slideOf(
    boardOf([
      frame('b_t', 0, 'Sums'),
      {
        edit: 'setBoardTable',
        id: 'b_t',
        columns: [
          { id: 'c_1', label: 'A', width: 60 },
          { id: 'c_2', label: 'B', width: 60 },
        ],
        rows: [
          { id: 'r_1', height: 24, cells: ['=2+3', null] },
          { id: 'r_2', height: 24, cells: [null, null] },
        ],
        merges: [{ row: 'r_1', column: 'c_1', toRow: 'r_2', toColumn: 'c_2' }],
      },
    ]),
  )
  const cells = every(slide, 'a:tc').slice(2)
  expect(cells.map(({ attributes }) => attributes)).toEqual([
    { gridSpan: '2', rowSpan: '2' },
    { rowSpan: '2', hMerge: '1' },
    { gridSpan: '2', vMerge: '1' },
    { hMerge: '1', vMerge: '1' },
  ])
  expect(every(slide, 'a:t').map((one) => one.children.join(''))).toContain('5')
})

test('a table, a chart, a schedule and a mind map in the colours of a theme are in these colours in PowerPoint', async () => {
  const state = boardOf([
    { edit: 'setTheme', theme: 'forest' },
    frame('b_1', 0, 'Orders'),
    {
      ...{ edit: 'setBoardTable', id: 'b_1', rows: [{ id: 'r_1', height: 24, cells: ['East', 3] }] },
      columns: [
        { id: 'c_1', label: 'City', width: 60 },
        { id: 'c_2', label: 'Orders', width: 60 },
      ],
    } as BoardEdit,
    { edit: 'addChart', id: 'b_2', table: 'b_1', kind: 'column', x: 300, y: 0 },
    frame('b_3', 900, 'Ideas'),
    { edit: 'addBranch', id: 'b_3', parent: null, position: 0, label: 'Task' },
  ])
  const { slide } = await slideOf(state),
    colours = new Set(every(slide, 'a:srgbClr').map(({ attributes }) => String(attributes['val']).toLowerCase()))
  expect([...colours]).toEqual(expect.arrayContaining(['3f7a47', '1f3322', 'f7faf2']))
  for (const usual of ['192738', 'eef2f7', 'd5dce4', '496581', 'e3eef7', '257de0']) expect(colours).not.toContain(usual)
  expect(every(slide, 'a:latin').every(({ attributes }) => attributes['typeface'] === 'Cambria')).toBe(true)
})

test('a table on a slide has the border of its frame around it, also when a row grows', async () => {
  const { slide } = await slideOf(
    boardOf([
      frame('b_t', 0, 'Sums'),
      { edit: 'restyleFrames', ids: ['b_t'], set: { borderColour: '#c0392b', borderWidth: 2 } },
      {
        edit: 'setBoardTable',
        id: 'b_t',
        columns: ['A', 'B', 'C'].map((label, at) => ({ id: `c_${at + 1}`, label, width: 60 })),
        rows: [1, 2].map((at) => ({ id: `r_${at}`, height: 24, cells: ['x', null, 'Words that need a second line'] })),
      },
    ]),
  )
  const colours = (cell: Element) =>
    ['a:lnL', 'a:lnR', 'a:lnT', 'a:lnB'].map((side) => only(value(every(cell, side)[0]), 'a:srgbClr').val === 'C0392B')
  expect(every(slide, 'a:tc').map(colours)).toEqual([
    [true, false, true, false],
    [false, false, true, false],
    [false, true, true, false],
    [true, false, false, false],
    [false, false, false, false],
    [false, true, false, false],
    [true, false, false, true],
    [false, false, false, true],
    [false, true, false, true],
  ])
  // The shape below has no border of its own, or it would run through the row that grew.
  expect(every(value(every(slide, 'p:sp')[0]), 'a:ln').flatMap((line) => every(line, 'a:srgbClr'))).toEqual([])
})
