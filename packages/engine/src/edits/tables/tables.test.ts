import { expect, test } from 'vitest'
import { type BoardEdit, board, boards, contentMarks, OpenArtifact, scene } from '../../index.ts'
import type { Recorded } from '../../kernel/changes/change.ts'
import type { RawEdit } from '../../kernel/define/edit.ts'
import { isRefusal, type Refusal } from '../../kernel/define/refusal.ts'
import { bytesOfText, textOfBytes } from '../../xml/encoding.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}
const context = () => {
  let id = 0
  return () => ({
    ids: { next: () => String(++id) },
    author: 'u_1',
    now: '2026-01-01T00:00:00Z',
    upload: () => undefined,
  })
}
const columns = [
  { id: 'c_1', label: 'City', width: 100 },
  { id: 'c_2', label: 'Orders', width: 80 },
  { id: 'c_3', label: 'Returns', width: 80 },
]
const rows = [
  { id: 'r_1', height: 30, cells: ['East', 12, 3] },
  { id: 'r_2', height: 30, cells: ['West', -6, 1] },
  { id: 'r_3', height: 30, cells: ['North', null, 2] },
]
const start = [
  { edit: 'addFrame', id: 'b_t', label: 'Sales', x: 0, y: 0, width: 260, height: 118, clip: true },
  { edit: 'setBoardTable', id: 'b_t', columns, rows },
] satisfies readonly BoardEdit[]
function sample(...more: readonly BoardEdit[]) {
  const session = boards.create('Data', { context: context() })
  value(session.edit([...start, ...more]))
  const frame = (id: string) => scene(session.reader).find((one) => one.id === id)
  const table = () => {
    const found = frame('b_t')?.matrix
    if (found === undefined) throw new Error('No table')
    return found
  }
  return { session, frame, table, cells: () => table().rows.map((row) => row.cells) }
}

const changes: readonly (readonly [string, BoardEdit, (board: ReturnType<typeof sample>) => void])[] = [
  [
    'adds a row, and the frame grows with it',
    { edit: 'insertBoardRow', id: 'b_t', before: 'r_2', cells: ['South', 7] },
    ({ cells, frame }) => {
      expect(cells()[1]).toEqual(['South', 7, null])
      expect(frame('b_t')?.height).toBe(148)
    },
  ],
  [
    'adds a column between two others',
    { edit: 'insertBoardColumn', id: 'b_t', before: 'c_2', label: 'Manager', cells: ['Ana'] },
    ({ table, cells, frame }) => {
      expect(table().columns.map(({ label }) => label)).toEqual(['City', 'Manager', 'Orders', 'Returns'])
      expect(cells()[0]).toEqual(['East', 'Ana', 12, 3])
      expect(frame('b_t')?.width).toBe(380)
    },
  ],
  [
    'deletes a row',
    { edit: 'deleteBoardRow', id: 'b_t', row: 'r_1' },
    ({ cells }) => expect(cells().map(([city]) => city)).toEqual(['West', 'North']),
  ],
  [
    'deletes a column',
    { edit: 'deleteBoardColumn', id: 'b_t', column: 'c_2' },
    ({ cells }) => expect(cells()[0]).toEqual(['East', 3]),
  ],
  [
    'moves a row',
    { edit: 'moveBoardRow', id: 'b_t', row: 'r_3', before: 'r_1' },
    ({ cells }) => expect(cells().map(([city]) => city)).toEqual(['North', 'East', 'West']),
  ],
  [
    'moves a column with its cells',
    { edit: 'moveBoardColumn', id: 'b_t', column: 'c_1', before: null },
    ({ cells }) => expect(cells()[0]).toEqual([12, 3, 'East']),
  ],
  [
    'renames and widens a column',
    { edit: 'setBoardColumn', id: 'b_t', column: 'c_1', label: 'Town', width: 130 },
    ({ table, frame }) => {
      expect(table().columns[0]).toMatchObject({ label: 'Town', width: 130 })
      expect(frame('b_t')?.width).toBe(290)
    },
  ],
  [
    'hides the column names',
    { edit: 'showBoardHeading', id: 'b_t', shown: false },
    (board) => {
      const frame = board.frame('b_t')
      expect(frame?.height).toBe(90)
      expect(frame && contentMarks(frame)?.map((mark) => mark.text)).not.toContain('City')
    },
  ],
  [
    'fills a pasted range and makes the rows and columns it needs',
    {
      edit: 'fillBoardCells',
      id: 'b_t',
      row: 'r_3',
      column: 'c_3',
      values: [
        [5, 'x'],
        [6, 'y'],
      ],
      headings: ['Back', 'Remark'],
    },
    ({ table, cells }) => {
      expect(cells().slice(2)).toEqual([
        ['North', null, 5, 'x'],
        [null, null, 6, 'y'],
      ])
      expect(table().columns.map(({ label }) => label)).toEqual(['City', 'Orders', 'Back', 'Remark'])
    },
  ],
  [
    'colours, thickens and aligns a block of cells',
    {
      edit: 'styleBoardCells',
      id: 'b_t',
      from: { row: 'r_2', column: 'c_2' },
      to: { row: 'r_1', column: 'c_1' },
      fill: '#ffe27a',
      bold: true,
      align: 'center',
    },
    ({ frame, table }) => {
      expect(table().rows.map(({ looks }) => looks?.length ?? 0)).toEqual([2, 2, 0])
      const shown = frame('b_t')
      const east = shown && contentMarks(shown)?.find((mark) => mark.text === 'East')
      expect(east?.at).toMatchObject({ x: 50, 'text-anchor': 'middle', 'font-weight': 'bold' })
    },
  ],
]
test.each(changes)('%s, and undo puts it back', (_says, edit, check) => {
  const made = sample(),
    before = made.session.save()
  value(made.session.edit([edit]))
  check(made)
  const after = value(made.session.save())
  expect(isRefusal(boards.open(after, { context: context() }))).toBe(false)
  value(made.session.undo())
  expect(made.session.save()).toEqual(before)
  value(made.session.redo())
  expect(made.session.save()).toEqual(after)
})

test('says why a table cannot change like that', () => {
  const { session } = sample()
  const no = (edit: BoardEdit) => session.edit([edit])
  expect(no({ edit: 'deleteBoardRow', id: 'b_t', row: 'r_9' })).toMatchObject({ refused: 'deleted' })
  expect(no({ edit: 'setBoardColumn', id: 'b_t', column: 'c_1', label: ' ' })).toMatchObject({ refused: 'invalid' })
  expect(no({ edit: 'insertBoardRow', id: 'b_t', cells: ['a', 1, 2, 3] })).toMatchObject({
    message: 'This table has 3 columns. Add columns first',
  })
  const many = Array.from({ length: 256 }, () => ['x'])
  expect(no({ edit: 'fillBoardCells', id: 'b_t', row: 'r_2', values: many })).toMatchObject({
    message: 'A table holds at most 32 columns and 256 rows',
  })
})

test('a look goes away when it is cleared', () => {
  const { session, table } = sample()
  const corner = { row: 'r_1', column: 'c_1' }
  value(session.edit([{ edit: 'styleBoardCells', id: 'b_t', from: corner, fill: '#ffe27a', bold: true }]))
  value(session.edit([{ edit: 'styleBoardCells', id: 'b_t', from: corner, fill: null, bold: false }]))
  expect(table().rows[0]).not.toHaveProperty('looks')
})

/** Two people who both start from the same board. The second change arrives after the first. */
function meanwhile(first: RawEdit, second: RawEdit) {
  const bytes = value(sample().session.save()),
    settle = { now: '2026-01-01T00:00:00Z', fresh: 'no' } as const,
    open = () => new OpenArtifact(board, bytes)
  const done = (file: ReturnType<typeof open>, edit: RawEdit): Recorded => {
    const made = file.request([edit], context()(), settle)
    if ('refusal' in made) throw new Error(made.refusal.message)
    return made
  }
  const theirs = open(),
    one = done(theirs, first),
    two = done(open(), second)
  const clashes = theirs.clashes(two.touched, one.touched),
    result = theirs.accept(two.edits, settle)
  const cells = () =>
    theirs.reader.frames
      .values()
      .next()
      .value?.matrix?.rows.map((row) => row.cells)
  return { clashes, result, cells, undoFirst: () => theirs.accept(one.undo, settle, {}, 'undo') }
}
const write = (row: string, column: string, cell: string) => ({
  edit: 'setBoardCell',
  id: 'b_t',
  row,
  column,
  value: cell,
})

test('two people can fill in different cells at the same time, and each can undo their own', () => {
  const both = meanwhile(write('r_1', 'c_1', 'Mine'), write('r_2', 'c_1', 'Yours'))
  expect(both.clashes).toBe(false)
  expect(both.result).not.toHaveProperty('refusal')
  expect(both.cells()?.map(([city]) => city)).toEqual(['Mine', 'Yours', 'North'])
  expect(both.undoFirst()).not.toHaveProperty('refusal')
  expect(both.cells()?.map(([city]) => city)).toEqual(['East', 'Yours', 'North'])
})
test('a cell that is written while somebody adds a row and moves a column still lands in its place', () => {
  const { clashes, result, cells } = meanwhile(
    { edit: 'insertBoardRow', id: 'b_t', before: 'r_1', cells: ['South'] },
    write('r_1', 'c_2', 'Yours'),
  )
  expect([clashes, 'refusal' in result]).toEqual([false, false])
  expect(cells()?.[1]).toEqual(['East', 'Yours', 3])
  const moved = meanwhile(
    { edit: 'moveBoardColumn', id: 'b_t', column: 'c_2', before: 'c_1' },
    write('r_1', 'c_2', 'X'),
  )
  expect(moved.result).not.toHaveProperty('refusal')
  expect(moved.cells()?.[0]).toEqual(['X', 'East', 3])
})
test('the same cell, or a cell in a row that is gone, is refused', () => {
  for (const second of [write('r_1', 'c_1', 'Yours'), { edit: 'deleteBoardRow', id: 'b_t', row: 'r_1' }]) {
    const { clashes, result } = meanwhile(write('r_1', 'c_1', 'Mine'), second)
    expect(clashes).toBe(true)
    expect(result).toMatchObject({ refusal: { refused: 'changed_since' } })
  }
  const gone = meanwhile({ edit: 'deleteBoardColumn', id: 'b_t', column: 'c_1' }, write('r_1', 'c_1', 'Yours'))
  expect(gone.clashes).toBe(true)
  expect(gone.result).toMatchObject({ refusal: { refused: 'changed_since' } })
})

test('a board and an edit from before looks, headings and linked charts still work', () => {
  const plot = { kind: 'column', labels: 'c_1', values: 'c_2' }
  const frame = {
    id: 'b_t',
    parent: null,
    x: 0,
    y: 0,
    width: 400,
    height: 240,
    label: 'Sales',
    clip: true,
    locked: false,
  }
  const filled = rows.map((row) => ({ ...row, cells: row.cells.map((cell) => cell ?? 0) }))
  const old = JSON.stringify({
    version: 1,
    title: 'Old',
    frames: [{ ...frame, matrix: { columns, rows: filled, plot } }],
  })
  const session = value(boards.open(bytesOfText(old), { context: context() }))
  expect(textOfBytes(value(session.save()))).toBe(old)
  const file = new OpenArtifact(board, value(session.save()))
  const before = { columns, rows: filled, plot },
    after = { ...before, plot: { ...plot, kind: 'line' } }
  file.replay({
    edits: [{ edit: 'plotBoardTable', version: 1, recorded: { kind: 'matrix', id: 'b_t', before, after } }],
    results: undefined,
  })
  expect(file.reader.frames.values().next().value?.matrix?.plot).toEqual(after.plot)
})
