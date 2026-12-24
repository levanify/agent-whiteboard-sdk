import { expect, test } from 'vitest'
import { type BoardEdit, contentMarks, describeBoard, find, scene, seenTable } from '../../index.ts'
import { meanwhile, type Sheet, sheet, value } from './sheet.testing.ts'

const cells = [
  ['East', 12, 'open'],
  ['West', 40, null],
  ['Northwest', 7, 'closed'],
  ['Total', '=SUM(B1:B3)', null],
]
const by = (column: string, test: string | null, value?: string | number) =>
  ({
    ...{ edit: 'filterBoardTable', id: 'b_t', column: `c_${column}`, test },
    ...(value === undefined ? {} : { value }),
  }) as BoardEdit
const all = { edit: 'filterBoardTable', id: 'b_t' } as const
/** The names of the rows that a person sees. */
const seen = (made: Sheet) => seenTable(made.table()).shown.rows.map((row) => row.cells[0])
const frame = (made: Sheet) => {
  const found = scene(made.session.reader).find(({ id }) => id.endsWith('_t'))
  if (found === undefined) throw new Error('No frame')
  return found
}

test.each([
  ['contains', 'A', 'WEST', ['West', 'Northwest', 'Total']],
  ['is', 'A', 'west', ['West', 'Total']],
  ['is', 'B', '12', ['East', 'Total']],
  ['empty', 'C', undefined, ['West', 'Total']],
  ['larger', 'B', 7, ['East', 'West', 'Total']],
  ['smaller', 'B', '12', ['Northwest', 'Total']],
] as const)('shows the rows where a column %s, and keeps the totals', (test, column, compared, rows) => {
  const made = sheet(cells),
    before = value(made.session.save())
  made.edit(by(column, test, compared))
  expect(seen(made)).toEqual(rows)
  // The sum is still that of all rows.
  expect(seenTable(made.table()).shown.rows.at(-1)?.cells[1]).toBe(59)
  expect(made.table().rows).toHaveLength(4)
  const after = value(made.session.save())
  value(made.session.undo())
  expect(value(made.session.save())).toEqual(before)
  value(made.session.redo())
  expect(value(made.session.save())).toEqual(after)
})

test('the table says that rows are hidden, and its frame fits what is in sight', () => {
  const made = sheet(cells),
    { height } = frame(made)
  made.edit(by('B', 'larger', 20))
  const says = () => contentMarks(frame(made))?.flatMap(({ text }) => text ?? []) ?? []
  expect(says()).toContain('1 of 3 rows. Name B larger than 20')
  expect(says()).not.toContain('East')
  expect(frame(made).height).toBe(height - 2 * 30 + 24)
  made.edit(all)
  expect(frame(made).height).toBe(height)
  expect(says()).toContain('East')
  expect(made.table()).not.toHaveProperty('filter')
})

test('agents read all rows, and which of them are out of sight', () => {
  const made = sheet(cells, by('B', 'larger', 20))
  expect(describeBoard(made.reader()).frames[0]?.table).toMatchObject({
    filter: [{ column: 'c_B', test: 'larger', value: 20 }],
    hiddenRows: ['r_1', 'r_3'],
  })
  expect(made.read()).toHaveLength(4)
})

test('a row comes in sight once it matches, and a new empty one is there to be filled in', () => {
  const made = sheet(cells, by('B', 'larger', 20))
  made.edit({ edit: 'setBoardCell', id: 'b_t', row: 'r_1', column: 'c_B', value: 30 })
  expect(seen(made)).toEqual(['East', 'West', 'Total'])
  const { height } = frame(made)
  made.edit({ edit: 'insertBoardRow', id: 'b_t', before: 'r_4', height: 30 })
  expect(seen(made)).toEqual(['East', 'West', null, 'Total'])
  expect(frame(made).height).toBe(height + 30)
})

test('several columns are tested together, one test for each', () => {
  const made = sheet(cells, by('B', 'larger', 5), by('A', 'contains', 'west'))
  expect(seen(made)).toEqual(['West', 'Northwest', 'Total'])
  made.edit(by('B', 'larger', 20))
  expect(seen(made)).toEqual(['West', 'Total'])
  expect(made.table().filter).toHaveLength(2)
  made.edit(by('B', null))
  expect(seen(made)).toEqual(['West', 'Northwest', 'Total'])
  made.edit({ edit: 'deleteBoardColumn', id: 'b_t', column: 'c_A' })
  expect(made.table()).not.toHaveProperty('filter')
})

test('rows that are merged with each other come and go together', () => {
  const made = sheet(cells.slice(0, 3), {
    ...{ edit: 'mergeBoardCells', id: 'b_t' },
    ...{ from: { row: 'r_1', column: 'c_C' }, to: { row: 'r_2', column: 'c_C' } },
  })
  made.edit(by('B', 'larger', 20))
  expect(seen(made)).toEqual(['East', 'West'])
  made.edit(by('B', 'smaller', 10))
  expect(seen(made)).toEqual(['Northwest'])
})

test('sorting goes on over all rows, and the filter stays', () => {
  const made = sheet(cells, by('B', 'larger', 10))
  made.edit({ edit: 'sortBoardRows', id: 'b_t', column: 'c_B', descending: true })
  expect(seen(made)).toEqual(['West', 'East', 'Total'])
  expect(made.seen().map(([name]) => name)).toEqual(['West', 'East', 'Northwest', 'Total'])
})

test('words in a hidden row are found, at the table itself', () => {
  const made = sheet(cells, by('B', 'larger', 20)),
    { x, y, width, height } = frame(made)
  const [found] = find(made.reader(), { text: 'Northwest' })
  expect(found?.box).toEqual({ x, y, width, height })
})

test('says what a filter needs', () => {
  const made = sheet(cells)
  const no = (edit: BoardEdit) => made.refusal(edit)?.message
  expect(no(by('B', 'larger', 'many'))).toBe('The tests larger and smaller compare numbers. Give a number, such as 100')
  expect(no(by('B', 'contains'))).toContain('use "empty"')
  expect(no(by('B', 'empty', 3))).toContain('takes no value')
  expect(no(by('Z', 'is', 3))).toContain('no such row or column')
  expect(no({ ...all, test: 'is', value: 3 })).toContain('Name the column')
  expect(no({ ...all, column: 'c_A' })).toContain('Choose a test')
  made.edit({ edit: 'plotBoardTable', id: 'b_t', kind: 'column' })
  expect(no(by('B', 'larger', 3))).toContain('shows a chart')
})

test('one person filters while another writes, and two different filters are not mixed', () => {
  const write = { edit: 'setBoardCell', id: 'b_t', row: 'r_3', column: 'c_B', value: 99 }
  const together = meanwhile(sheet(cells), by('B', 'larger', 20), write)
  expect(together.result).not.toHaveProperty('refusal')
  expect(together.seen()[2]?.[1]).toBe(99)
  expect(meanwhile(sheet(cells), by('B', 'larger', 20), by('A', 'is', 'East')).result).toMatchObject({
    refusal: { refused: 'changed_since' },
  })
  // A filter on a column that is gone would hide everything.
  const gone = { edit: 'deleteBoardColumn', id: 'b_t', column: 'c_B' } as const
  expect(meanwhile(sheet(cells), by('B', 'larger', 20), gone).result).toHaveProperty('refusal')
  expect(meanwhile(sheet(cells), gone, by('B', 'larger', 20)).result).toHaveProperty('refusal')
})
