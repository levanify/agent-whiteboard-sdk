import { readFile } from 'node:fs/promises'
import { beforeAll, expect, test } from 'vitest'
import {
  boards,
  describeBoard,
  type FontBook,
  inserting,
  isRefusal,
  loadFonts,
  type OfficeWish,
  pptx,
  type Refusal,
  readOffice,
  sheetsOf,
} from '../index.ts'
import { wrapped } from '../layout/measure.ts'
import { paragraph, presentation, wordDocument, workbook, xy } from './office/made-files.ts'

let fonts: FontBook
beforeAll(async () => {
  fonts = await loadFonts((file) => readFile(new URL(`../../fonts/${file}`, import.meta.url)))
})
function value<T>(result: T | Refusal | undefined): T {
  if (isRefusal(result)) throw new Error(result.message)
  if (result === undefined) throw new Error('Nothing there')
  return result
}
let id = 0
const next = () => `n${++id}`
/** Brings a file onto a new board. `rows` are the cells as an agent reads them: a formula with what it gives. */
async function brought(file: Uint8Array, wish: OfficeWish = {}) {
  const read = value(await readOffice(file, wish, { fonts, next, picture: async (picture) => picture })),
    session = boards.create('Plan', {
      context: () => ({ ids: { next }, author: 'u_1', now: '2026-01-01T00:00:00Z', upload: () => undefined }),
    })
  value(session.edit(inserting(read, 0, 0)))
  const table = () => {
    const found = describeBoard(value(session.reader)).frames.find((frame) => 'table' in frame)
    if (found === undefined || !('table' in found)) throw new Error('No table')
    return { id: found.id, ...found.table }
  }
  const rows = () =>
    table().rows.map(({ cells }) =>
      cells.map((cell) =>
        typeof cell === 'object' && cell !== null
          ? `${cell.formula} → ${'value' in cell ? cell.value : 'fault'}`
          : cell,
      ),
    )
  return { session, leftOut: read.leftOut, table, rows }
}

const number = (at: string, said: number, formula = '') => `<c r="${at}">${formula}<v>${said}</v></c>`,
  text = (at: string, said: string) => `<c r="${at}" t="inlineStr"><is><t>${said}</t></is></c>`,
  f = (said: string, about = '') => `<f${about}>${said}</f>`,
  row = (at: number, ...cells: readonly string[]) => `<row r="${at}">${cells.join('')}</row>`,
  usual = 'A formula became its last result'
/** Prices in B2:B4 below the headings, with a total for each row and one for all. */
const bill = (...more: readonly string[]) =>
  [
    row(1, text('A1', 'Item'), text('B1', 'Price'), text('C1', 'Count'), text('D1', 'Total')),
    row(
      2,
      text('A2', 'Pen'),
      number('B2', 2),
      number('C2', 10),
      number('D2', 20, f('B2*C2', ' t="shared" ref="D2:D4" si="0"')),
    ),
    row(
      3,
      text('A3', 'Pad'),
      number('B3', 0.1),
      number('C3', 3),
      number('D3', 0.30000000000000004, f('', ' t="shared" si="0"')),
    ),
    row(4, text('A4', 'Ink'), number('B4', 7), number('C4', 1), number('D4', 7, f('', ' t="shared" si="0"'))),
    row(
      5,
      text('A5', 'All'),
      number('B5', 9.1, f('SUM(B1:B4)')),
      number('C5', 14, f('SUM($C$2:C4)')),
      number('D5', 27.3, f('SUM(D:D)')),
    ),
    ...more,
  ].join('')

test('formulas of a sheet go on working on the board, with their cells one row up', async () => {
  const { session, table, rows, leftOut } = await brought(await workbook({ Bill: bill() }))
  expect(rows()).toEqual([
    ['Pen', 2, 10, '=B1*C1 → 20'],
    ['Pad', 0.1, 3, '=B2*C2 → 0.3'],
    ['Ink', 7, 1, '=B3*C3 → 7'],
    // A range that takes in the headings begins below them. One of a whole column is nothing that a board knows.
    ['All', '=SUM(B1:B3) → 9.1', '=SUM($C$1:C3) → 14', 27.3],
  ])
  expect(leftOut).toEqual([usual])

  const { id, rows: held, columns } = table()
  value(session.edit([{ edit: 'setBoardCell', id, row: held[2]?.id ?? '', column: columns[1]?.id ?? '', value: 8 }]))
  expect(rows()[2]?.[3]).toBe('=B3*C3 → 8')
  expect(rows()[3]?.[1]).toBe('=SUM(B1:B3) → 10.1')
  value(session.undo())
  expect(rows()[3]?.[1]).toBe('=SUM(B1:B3) → 9.1')
  value(session.undo())
  expect(describeBoard(value(session.reader)).frames).toEqual([])
})

test('a formula that a board would work out differently is its last result, and takes no other along', async () => {
  const { rows, leftOut } = await brought(
    await workbook({
      Bill: bill(
        // Unknown to a board, and one that needs it.
        row(6, text('A6', 'Look'), number('B6', 7, f('VLOOKUP("Ink",A2:B4,2,FALSE)')), number('C6', 14, f('B6*2'))),
        // Counts a heading, names one, and asks another sheet.
        row(
          7,
          number('B7', 4, f('COUNTA(A1:A4)')),
          `<c r="C7" t="str">${f('B1&amp;"!"')}<v>Price!</v></c>`,
          number('D7', 3, f("'My sheet'!A1+1")),
        ),
        // A wrong answer in the file, a fault, a day, several cells at once, and one that needs itself.
        row(
          8,
          number('B8', 5, f('1+1')),
          `<c r="C8" t="e">${f('1/0')}<v>#DIV/0!</v></c>`,
          `<c r="D8" s="1">${f('46081+1')}<v>46082</v></c>`,
        ),
        row(
          9,
          number('B9', 3, f('B2+1', ' t="array" ref="B9:B9"')),
          number('C9', 1, f('C9')),
          number('D9', 21, f('B2+Z99+19')),
        ),
        row(
          10,
          `<c r="B10" t="b">${f('B2&gt;1')}<v>1</v></c>`,
          number('C10', 1, f('IF(B10,1,2)')),
          `<c r="D10" t="str">${f('_xlfn.CONCAT(A2,"-",$B$2)')}<v>Pen-2</v></c>`,
        ),
      ),
    }),
  )
  expect(rows().slice(4)).toEqual([
    ['Look', 7, '=B5*2 → 14', null],
    [null, 4, 'Price!', 3],
    [null, 5, '#DIV/0!', '2026-03-01'],
    [null, 3, 1, 21],
    [null, '=B1>1 → TRUE', '=IF(B9,1,2) → 1', '=CONCAT(A1,"-",$B$1) → Pen-2'],
  ])
  expect(leftOut).toEqual(['A cell shows that its formula went wrong', `${usual} (11 times)`])
})

test('formulas of a chosen range only reach into that range', async () => {
  const file = await workbook({ Bill: bill() })
  const { rows } = await brought(file, { range: 'B3:D5' })
  // No headings here. C2, B1 and B2 are outside of it.
  expect(rows()).toEqual([
    [0.1, 3, '=A1*B1 → 0.3'],
    [7, 1, '=A2*B2 → 7'],
    [9.1, 14, 27.3],
  ])
  const all = await brought(file, { range: 'B1:D5' })
  expect(all.rows()[3]?.[0]).toBe('=SUM(A1:A3) → 9.1')
})

test('a sheet that no program has worked out yet is worked out on the board', async () => {
  const sheet = `${row(1, text('A1', 'Sum'), text('B1', 'Twice'))}${row(2, '<c r="A2"><v>4</v></c>', `<c r="B2">${f('A2*2')}</c>`)}${row(3, `<c r="A3">${f('SUM(A2:A2)')}</c>`, `<c r="B3">${f('NOW()')}</c>`)}${row(4, `<c r="A4">${f('SUM(A2:A3)')}</c>`)}`
  const { rows, leftOut } = await brought(await workbook({ A: sheet }))
  expect(rows()).toEqual([
    [4, '=A1*2 → 8'],
    ['=SUM(A1:A1) → 4', null],
    ['=SUM(A1:A2) → 8', null],
  ])
  expect(leftOut).toEqual([
    'A formula that was never worked out in its own program is worked out here (3 times)',
    'A formula that was never worked out is an empty cell. Open the file in its own program and save it',
  ])
})

test('a heading has room for its letters, however narrow the column of the sheet is', async () => {
  const { table } = await brought(
    await workbook(
      { A: `${row(1, text('A1', 'Quantity sold'), text('B1', 'No'))}${row(2, number('A2', 1), number('B2', 2))}` },
      { more: '<cols><col min="1" max="1" width="4"/><col min="2" max="2" width="30"/></cols>' },
    ),
  )
  const [sold, no] = table().columns
  expect(sold?.width).toBeGreaterThan(85)
  expect(no?.width).toBe(215)
})

test('a day or a long number of a sheet stays on one line, however narrow its column is', async () => {
  const day = (at: string, said: number) => `<c r="${at}" s="1"><v>${said}</v></c>`,
    { table, session } = await brought(
      await workbook(
        {
          A: [
            row(1, text('A1', 'When'), text('B1', 'Share'), text('C1', 'Note')),
            row(2, day('A2', 46_082), number('B2', 0.0123456790123457, f('1/81')), text('C2', 'one two three four')),
            row(3, day('A3', 46_083), number('B3', 1), text('C3', '11.1')),
            row(4, day('A4', 46_084), number('B4', 1), text('C4', 'TRUE')),
          ].join(''),
        },
        { more: '<cols><col min="1" max="3" width="6"/></cols>' },
      ),
    )
  const [when, share, note] = table().columns
  expect(table().rows[0]?.cells[0]).toBe('2026-03-01')
  expect(when?.width).toBeGreaterThan(80)
  expect(share?.width).toBeGreaterThan(120)
  expect(note?.width).toBeLessThan(80)
  const [frame] = value(session.reader).frames.values(),
    high = (words: string) => Math.max(28, wrapped(words, (note?.width ?? 0) - 16, 100, 12, true).length * 16 + 8)
  expect(frame?.matrix?.rows[0]?.height).toBe(high('one two three four'))
  expect(frame?.matrix?.rows.slice(1).map(({ height }) => height)).toEqual([28, 28])
})

test('the colours of the first row of a sheet, which are not there in the headings of a table, are named', async () => {
  const filled = `<c r="A1" t="inlineStr" s="3"><is><t>City</t></is></c>`
  const { leftOut } = await brought(await workbook({ A: `${row(1, filled)}${row(2, text('A2', 'Oslo'))}` }))
  expect(leftOut).toEqual(['The headings of a table have one colour'])
})

test('merged cells of a sheet stay merged, without what is hidden or outside', async () => {
  const sheet = `${row(1, text('A1', 'Year'))}${row(2, text('A2', 'North'), number('B2', 1), number('C2', 2))}<row r="3" hidden="1">${number('B3', 5)}</row>${row(4, number('B4', 3), number('C4', 6, f('SUM(B4:C2)-B2-C2-B4+3+0')))}`
  const { table, leftOut } = await brought(
    await workbook(
      { A: sheet },
      {
        more: '<mergeCells count="3"><mergeCell ref="A1:C1"/><mergeCell ref="A2:A4"/><mergeCell ref="F1:G9"/></mergeCells>',
      },
    ),
  )
  // A merged cell cannot be a heading, so all rows are rows.
  expect(table()).toMatchObject({
    heading: false,
    rows: [{ cells: ['Year', null, null] }, { cells: ['North', 1, 2] }, { cells: [null, 3, 6] }],
    merges: [
      { row: 'r_1', column: 'c_1', toRow: 'r_1', toColumn: 'c_3' },
      { row: 'r_2', column: 'c_1', toRow: 'r_3', toColumn: 'c_1' },
    ],
  })
  expect(leftOut).toEqual(['A hidden row', usual])
})

test('merged cells of a document and of a slide stay merged, there and back', async () => {
  const td = (said: string, about = '') => `<w:tc><w:tcPr>${about}</w:tcPr>${paragraph(said)}</w:tc>`,
    down = (said: string) => `<w:vMerge${said}/>`
  const document = await brought(
    await wordDocument(
      `<w:tbl><w:tblGrid>${'<w:gridCol w:w="1500"/>'.repeat(3)}</w:tblGrid><w:tr>${td('Plan', '<w:gridSpan w:val="2"/>')}${td('Who', down(' w:val="restart"'))}</w:tr><w:tr>${td('A')}${td('B')}${td('', down(''))}</w:tr><w:tr>${td('C')}${td('D')}${td('Ann', down(' w:val="restart"'))}</w:tr></w:tbl>`,
    ),
  )
  const merges = [
    { row: 'r_1', column: 'c_1', toRow: 'r_1', toColumn: 'c_2' },
    { row: 'r_1', column: 'c_3', toRow: 'r_2', toColumn: 'c_3' },
  ]
  expect(document.table()).toMatchObject({
    rows: [{ cells: ['Plan', null, 'Who'] }, { cells: ['A', 'B', null] }, { cells: ['C', 'D', 'Ann'] }],
    merges,
  })
  expect(document.leftOut.join()).not.toContain('erged')

  const cell = (said: string, about = '') =>
    `<a:tc ${about}><a:txBody><a:p><a:r><a:t>${said}</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>`
  const slide = await brought(
    await presentation([
      {
        shapes: `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="7" name="G"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm>${xy(50, 100, 300, 200)}</p:xfrm><a:graphic><a:graphicData><a:tbl><a:tblPr/><a:tblGrid>${'<a:gridCol w="952500"/>'.repeat(3)}</a:tblGrid><a:tr h="381000">${cell('Plan', 'gridSpan="2"')}${cell('', 'hMerge="1"')}${cell('Who', 'rowSpan="2"')}</a:tr><a:tr h="381000">${cell('A')}${cell('B')}${cell('', 'vMerge="1"')}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`,
      },
    ]),
  )
  expect(slide.table()).toMatchObject({ rows: [{ cells: ['Plan', null, 'Who'] }, { cells: ['A', 'B', null] }], merges })
  const sheets = value(await sheetsOf(value(slide.session.reader), {}, 'frames')),
    again = await brought(value(await pptx(sheets.sheets, 'Plan', fonts)).bytes)
  expect(again.table().merges).toEqual(merges)
})

test('a text of a document that changes sides goes on in a text of its own', async () => {
  const side = (said: string) => `<w:jc w:val="${said}"/>`
  const file = wordDocument(
    [
      paragraph('Ann Lee', side('right')),
      paragraph('Oslo', side('right')),
      paragraph(''),
      paragraph('Dear Bob,'),
      paragraph('Here it is.', side('both')),
      paragraph('Yours', side('center')),
    ].join(''),
  )
  const { session, leftOut } = await brought(await file)
  expect([...value(session.reader).frames.values()].map(({ label, style }) => [label, style?.align ?? 'left'])).toEqual(
    [
      ['Ann Lee\nOslo', 'right'],
      ['Dear Bob,\nHere it is.', 'left'],
      ['Yours', 'center'],
    ],
  )
  expect(leftOut).toEqual([])
})
