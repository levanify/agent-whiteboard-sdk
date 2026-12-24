import { expect, test } from 'vitest'
import { type BoardEdit, board, boards, contentMarks, find, OpenArtifact, scene, tableCsv } from '../../index.ts'
import { bytesOfText, textOfBytes } from '../../xml/encoding.ts'
import { meanwhile, sheet, value } from './sheet.testing.ts'

/** What one formula gives beside these numbers and words. */
function result(formula: string, others: readonly (readonly (string | number | null)[])[] = [[2, 3, 'Tea', null]]) {
  const [first = [], ...rest] = others
  return sheet([[...first, formula], ...rest.map((row) => [...row, null])])
    .seen()[0]
    ?.at(-1)
}

test.each([
  ['=A1+B1*3', 11],
  ['=(A1+B1)*3', 15],
  ['=B1-A1-1', 0],
  ['=12/4/3', 1],
  ['=2^3^2', 64],
  ['=-A1^2', 4],
  ['=50%*A1', 1],
  ['=0.1+0.2', 0.3],
  ['=1.5e3', 1500],
  ['=a1 + $B$1', 5],
  ['=A1&" cups"', '2 cups'],
  ['="He said ""yes"""', 'He said "yes"'],
  ['=C1', 'Tea'],
  ['=D1', null],
  ['=D1+1', 1],
  ['="12"+1', 13],
  ['=A1<B1', 'TRUE'],
  ['=A1>=B1', 'FALSE'],
  ['=C1="tea"', 'TRUE'],
  ['=C1<>"tea"', 'FALSE'],
  ['=D1=0', 'TRUE'],
  ['=D1=""', 'TRUE'],
  ['=0.1+0.2=0.3', 'TRUE'],
  ['=SUM(A1:D1)', 5],
  ['=SUM(A1:B1, 10; 5)', 20],
  ['=sum(B1:A1)', 5],
  ['=AVERAGE(A1:D1)', 2.5],
  ['=MIN(A1:D1)', 2],
  ['=MAX(A1:D1, 9)', 9],
  ['=COUNT(A1:D1)', 2],
  ['=COUNTA(A1:D1)', 3],
  ['=ROUND(2.5)', 3],
  ['=ROUND(-2.5)', -3],
  ['=ROUND(1.005, 2)', 1.01],
  ['=ROUND(1234, -2)', 1200],
  ['=ABS(A1-B1)', 1],
  ['=IF(A1>1, "many", "few")', 'many'],
  ['=IF(A1>5, "many")', null],
  ['=IF(A1=0, 0, B1/A1)', 1.5],
  ['=IF(FALSE, 1/0, "fine")', 'fine'],
  ['=AND(A1>1, B1>1)', 'TRUE'],
  ['=AND(A1>1, B1>9)', 'FALSE'],
  ['=OR(A1>9, B1>1)', 'TRUE'],
  ['=CONCAT(C1, " for ", A1)', 'Tea for 2'],
  ['=CONCAT(A1:D1)', '23Tea'],
])('%s gives %s', (formula, expected) => {
  expect(result(formula)).toBe(expected)
})

test.each([
  ['=A1/0', 'Divided by 0'],
  ['=C1*2', 'Not a number'],
  ['=Z9', 'No cell Z9'],
  ['=SUM(A1:A9)', 'No cell A9'],
  ['=MEDIAN(A1)', 'No function MEDIAN'],
  ['=toString(1)', 'No function TOSTRING'],
  ['=constructor(1)', 'No function CONSTRUCTOR'],
  ['=price', 'What is PRICE?'],
  ['=A1:B1', 'A range needs SUM'],
  ['=ROUND()', 'ROUND needs 1 or 2 values'],
  ['=(A1+1', 'A bracket is missing'],
  ['=A1+', 'Not a formula'],
  ['=1 2', 'Not a formula'],
  ['="no end', 'Not a formula'],
  ['=AVERAGE(C1)', 'No numbers'],
  ['=10^400', 'Too large a number'],
  ['=(-8)^0.5', 'Not a number'],
  ['=E1', 'Goes in a circle'],
  [`=${'('.repeat(500)}1${')'.repeat(500)}`, 'Too many brackets'],
  [`=${'1+'.repeat(5000)}1`, 'Too long a formula'],
  [`=1${'%'.repeat(5000)}`, 'Too long a formula'],
])('%s says "%s" in its cell', (formula, says) => {
  expect(result(formula)).toBe(says)
})

test('a formula follows its cells, and a fault names the cell that it comes from', () => {
  const { edit, seen } = sheet([
    [2, '=A1*2', '=B1+1'],
    [5, '=SUM(B1:C1)', null],
  ])
  expect(seen()).toEqual([
    [2, 4, 5],
    [5, 9, null],
  ])
  edit({ edit: 'setBoardCell', id: 'b_t', row: 'r_1', column: 'c_A', value: 10 })
  expect(seen()[1]?.[1]).toBe(41)
  edit({ edit: 'setBoardCell', id: 'b_t', row: 'r_1', column: 'c_A', value: 'ten' })
  expect(seen()).toEqual([
    ['ten', 'Not a number', 'Fault in B1'],
    [5, 'Fault in B1', null],
  ])
})
test('cells in a circle say so, and those that need them name one of them', () => {
  expect(sheet([['=B1', '=C1', '=A1', '=A1+1', 7]]).seen()[0]).toEqual([
    'Goes in a circle',
    'Goes in a circle',
    'Goes in a circle',
    'Fault in A1',
    7,
  ])
})

const total = [[1], [2], [3], ['=SUM(A1:A3)'], ['=A1']]
test.each<readonly [string, BoardEdit, readonly unknown[], readonly string[]]>([
  [
    'a row in between is added to the sum',
    { edit: 'insertBoardRow', id: 'b_t', before: 'r_2', cells: [10] },
    [1, 10, 2, 3, 16, 1],
    ['=SUM(A1:A4)', '=A1'],
  ],
  [
    'a row above moves everything down',
    { edit: 'insertBoardRow', id: 'b_t', before: 'r_1', cells: [10] },
    [10, 1, 2, 3, 6, 1],
    ['=SUM(A2:A4)', '=A2'],
  ],
  [
    'the last row of a sum is deleted',
    { edit: 'deleteBoardRow', id: 'b_t', row: 'r_3' },
    [1, 2, 3, 1],
    ['=SUM(A1:A2)', '=A1'],
  ],
  [
    'the first row of a sum is deleted, and a formula for that cell alone says so',
    { edit: 'deleteBoardRow', id: 'b_t', row: 'r_1' },
    [2, 3, 5, 'Cell is gone'],
    ['=SUM(A1:A2)', '=#REF!'],
  ],
  [
    'the first row of a sum moves within it',
    { edit: 'moveBoardRow', id: 'b_t', row: 'r_1', before: 'r_3' },
    [2, 1, 3, 6, 1],
    ['=SUM(A1:A3)', '=A2'],
  ],
  [
    'the first row of a sum moves out of it, below the sum',
    { edit: 'moveBoardRow', id: 'b_t', row: 'r_1', before: null },
    [2, 3, 5, 1, 1],
    ['=SUM(A1:A2)', '=A5'],
  ],
  [
    'sorting keeps the sum of the sorted rows, and a formula for one cell follows it',
    { edit: 'sortBoardRows', id: 'b_t', column: 'c_A', descending: true, to: 'r_3' },
    [3, 2, 1, 6, 1],
    ['=SUM(A1:A3)', '=A3'],
  ],
])('%s', (_, edit, seen, formulas) => {
  const made = sheet(total),
    before = value(made.session.save())
  made.edit(edit)
  expect(made.seen().flat()).toEqual(seen)
  const cells = made.read()?.flat() ?? []
  expect(cells.flatMap((cell) => (typeof cell === 'object' && cell !== null ? cell.formula : []))).toEqual(formulas)
  value(made.session.undo())
  expect(value(made.session.save())).toEqual(before)
  expect(made.seen().flat()).toEqual([1, 2, 3, 6, 1])
})
test('columns that are moved, added and deleted take their formulas along', () => {
  const { edit, seen, read } = sheet([[4, 5, '=A1*B1', '=SUM($A1:C$1)']])
  edit(
    { edit: 'moveBoardColumn', id: 'b_t', column: 'c_A', before: 'c_C' },
    { edit: 'insertBoardColumn', id: 'b_t', label: 'New', before: 'c_B', cells: [1] },
  )
  expect(seen()).toEqual([[1, 5, 4, 20, 29]])
  expect(read()?.[0]?.slice(3)).toEqual([
    { formula: '=C1*B1', value: 20 },
    { formula: '=SUM($B1:D$1)', value: 29 },
  ])
  edit({ edit: 'deleteBoardColumn', id: 'b_t', column: 'c_B' })
  expect(seen()).toEqual([[1, 4, 'Cell is gone', 'Fault in C1']])
})
test('a row that is added can hold formulas for itself, and so can a block of cells', () => {
  const { edit, seen } = sheet([[1, 2]])
  edit(
    { edit: 'insertBoardRow', id: 'b_t', cells: [3, '=A2*A1'] },
    { edit: 'fillBoardCells', id: 'b_t', row: 'r_2', column: 'c_A', values: [[4], ['=B3', '=SUM(A1:A2)']] },
  )
  expect(seen()).toEqual([
    [1, 2],
    [4, 4],
    [5, 5],
  ])
})

test('an agent reads formula and result, and can write back what it read', () => {
  const made = sheet([[2, '=A1*2', "'=A1", '=A1/0']])
  const read = made.read()
  expect(read).toEqual([[2, { formula: '=A1*2', value: 4 }, "'=A1", { formula: '=A1/0', fault: 'Divided by 0' }]])
  const before = value(made.session.save())
  made.edit({ edit: 'fillBoardCells', id: 'b_t', values: read ?? [] })
  expect(value(made.session.save())).toEqual(before)
  made.edit({ edit: 'setBoardCell', id: 'b_t', row: 'r_1', column: 'c_A', value: { formula: '1+1' } })
  expect(made.seen()[0]?.[1]).toBe(4)
  expect(
    made.refusal({ edit: 'setBoardCell', id: 'b_t', row: 'r_1', column: 'c_A', value: `=${'1+'.repeat(30_000)}1` }),
  ).toMatchObject({ message: 'This formula is too long' })
})

test('text that begins with = in an older board stays that text, whatever else changes', () => {
  const frame = { id: 'b_t', parent: null, x: 0, y: 0, width: 200, height: 88, label: 'Old', clip: true, locked: false }
  const columns = [
    { id: 'c_A', label: 'A', width: 100 },
    { id: 'c_B', label: 'B', width: 100 },
  ]
  const old = JSON.stringify({
    version: 1,
    title: 'Old',
    frames: [{ ...frame, matrix: { columns, rows: [{ id: 'r_1', height: 60, cells: ['=1+1', 5] }] } }],
  })
  let id = 0
  const context = () => ({
    ids: { next: () => String(++id) },
    author: 'u_1',
    now: '2026-01-01T00:00:00Z',
    upload: () => undefined,
  })
  const session = value(boards.open(bytesOfText(old), { context }))
  expect(textOfBytes(value(session.save()))).toBe(old)
  value(
    session.edit([
      { edit: 'insertBoardColumn', id: 'b_t', label: 'C', cells: ['=B1*2'] },
      { edit: 'moveBoardColumn', id: 'b_t', column: 'c_B', before: 'c_A' },
      { edit: 'replaceText', find: '1+1', by: '2+2' },
    ]),
  )
  const table = session.reader?.frames.values().next().value?.matrix
  expect(table?.rows[0]?.cells.slice(0, 2)).toEqual([5, '=2+2'])
  expect(table && tableCsv(table)).toBe("B,A,C\r\n5,'=2+2,10\r\n")

  const file = new OpenArtifact(board, bytesOfText(old)),
    before = { columns, rows: [{ id: 'r_1', height: 60, cells: ['=1+1', 5] }] },
    after = { columns, rows: [{ id: 'r_1', height: 60, cells: ['=3+3', 5] }] }
  file.replay({
    edits: [{ edit: 'setBoardCell', version: 1, recorded: { kind: 'matrix', id: 'b_t', before, after } }],
    results: undefined,
  })
  expect(file.reader.frames.values().next().value?.matrix?.rows[0]?.cells[0]).toBe('=3+3')
})

test('charts, pictures and the search show results', () => {
  const { reader, edit, table } = sheet([
    ['East', 10, '=B1*2'],
    ['West', 20, '=B2/3'],
  ])
  edit({ edit: 'addChart', id: 'b_c', table: 'b_t', kind: 'column', labels: 'c_A', values: 'c_C' })
  const shown = scene(reader()),
    says = (id: string) =>
      shown.flatMap((one) => (one.id === id ? (contentMarks(one)?.flatMap(({ text }) => text ?? []) ?? []) : []))
  expect(says('b_c')).toContain('20')
  expect(says('b_t')).toContain('20')
  // As many decimals as the cell has room for, and never a digit less before the point.
  expect(says('b_t').find((text) => text.startsWith('6.6'))).toMatch(/^6\.6+7$/)
  expect(tableCsv(table())).toBe('Name A,Name B,Name C\r\nEast,10,20\r\nWest,20,6.66666666666667\r\n')
  expect(find(reader(), { text: '20' }).filter(({ on }) => on === 'b_t')).toMatchObject([
    { keeps: 'It is the result of a formula' },
    { keeps: 'It is a number' },
  ])
})

test('a formula lands in its cell while somebody adds a row above the cells that it names', () => {
  const { result, seen } = meanwhile(
    sheet([
      [1, null],
      [2, null],
    ]),
    { edit: 'insertBoardRow', id: 'b_t', before: 'r_1', cells: [50] },
    { edit: 'setBoardCell', id: 'b_t', row: 'r_2', column: 'c_B', value: '=A1+A2' },
  )
  expect(result).not.toHaveProperty('refusal')
  expect(seen()).toEqual([
    [50, null],
    [1, null],
    [2, 3],
  ])
})

test('a table full of formulas is worked out in a moment, or says that it is too much', () => {
  const chain = Array.from({ length: 256 }, (_, row) =>
    Array.from({ length: 8 }, (_, column) =>
      column > 0 ? `=${'ABCDEFGH'[column - 1]}${row + 1}+1` : row === 0 ? 1 : `=H${row}+1`,
    ),
  )
  expect(sheet(chain).seen().at(-1)?.at(-1)).toBe(256 * 8)
  const all = `=${Array.from({ length: 200 }, () => 'SUM(A1:A256)').join('+')}`,
    heavy = Array.from({ length: 256 }, () => [1, ...Array.from({ length: 7 }, () => all)]),
    start = performance.now(),
    seen = sheet(heavy).seen()
  expect(seen.at(-1)?.at(-1)).toBe('Too much to work out')
  expect(seen[0]?.[0]).toBe(1)
  expect(performance.now() - start).toBeLessThan(20_000)
})

const sorted = (rows: Parameters<typeof sheet>[0], more: { readonly from?: string; readonly to?: string } = {}) => {
  const made = sheet(rows)
  made.edit({ edit: 'sortBoardRows', id: 'b_t', column: 'c_A', ...more })
  return made.seen()
}
test('sorting leaves the rows below that add up the others where they are', () => {
  const total = [[3], [1], [2], ['=SUM(A1:A3)']]
  expect(sorted(total)).toEqual([[1], [2], [3], [6]])
  // Also when somebody chose all rows.
  expect(sorted(total, { from: 'r_1', to: 'r_4' })).toEqual([[1], [2], [3], [6]])
  expect(sorted([[3], [1], [null], ['=SUM(A1:A2)'], ['=AVERAGE(A1:A2)'], [null]])).toEqual([
    [1],
    [3],
    [null],
    [4],
    [2],
    [null],
  ])
})
test('sorting moves rows whose formulas are about themselves or one other row', () => {
  expect(
    sorted([
      [3, 1, '=SUM(A1:B1)'],
      [2, 5, '=SUM(A2:B2)'],
    ]),
  ).toEqual([
    [2, 5, 7],
    [3, 1, 4],
  ])
  expect(sorted([[3], ['=A1-1']])).toEqual([[2], [3]])
  // A sum so far takes its own row in.
  expect(
    sorted([
      [2, '=SUM(A1:A1)'],
      [1, '=SUM(A1:A2)'],
    ]).map(([first]) => first),
  ).toEqual([1, 2])
})
test('no words in a CSV file are worked out by the spreadsheet that opens it', () => {
  const says = (words: string) => {
    const read = tableCsv({
      columns: [{ id: 'c_a', label: 'A', width: 90 }],
      rows: [{ id: 'r_a', height: 24, cells: [words] }],
    } as never)
    return read.split('\r\n').slice(1, -1).join('\r\n').replaceAll('"', '')
  }
  for (const words of [
    '=1+1',
    '@SUM(1)',
    '-cmd',
    "-1+cmd|' /C calc'!A0",
    '+1+HYPERLINK(1)',
    '\t=1+1',
    ' =1+1',
    '\n=1+1',
  ])
    expect(says(words), words).toBe(`'${words}`)
  for (const words of ['-5', '-12.5 %', '+65 9123 4567', '- ', 'a=b', '1=1']) expect(says(words), words).toBe(words)
})
