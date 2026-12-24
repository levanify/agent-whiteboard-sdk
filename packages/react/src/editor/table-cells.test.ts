import { type BoardEdit, contentMarks, scene, shownTable } from '@agent-whiteboard/engine'
import { expect, test } from 'vitest'
import { MemoryBoard } from '../memory-board.ts'
import { functionsLike, isNaming } from './formula-hint.tsx'
import type { Command } from './frame-properties.tsx'
import { cellBox, chosenCells, type Range, typedIn } from './table-range.ts'
import { Unsaved } from './unsaved.ts'

/** A table of three rows and columns, where B2 to C3 are one cell. */
function table() {
  const board = new MemoryBoard()
  const edit = (edits: readonly (BoardEdit | Command)[]) => {
    const problem = board.edit([...edits])?.refusal.message
    if (problem !== undefined) throw new Error(problem)
  }
  edit([
    { edit: 'addFrame', id: 'b_t', x: 0, y: 0, width: 300, height: 118, label: 'Sums', clip: true },
    {
      edit: 'setBoardTable',
      id: 'b_t',
      columns: ['c_1', 'c_2', 'c_3'].map((id) => ({ id, label: `Name ${id}`, width: 100 })),
      rows: [
        { id: 'r_1', height: 30, cells: [1, 2, '=A1+B1'] },
        { id: 'r_2', height: 30, cells: [10, 'Both', null] },
        { id: 'r_3', height: 30, cells: [20, null, null] },
      ],
      merges: [{ row: 'r_2', column: 'c_2', toRow: 'r_3', toColumn: 'c_3' }],
    },
  ])
  const frame = () => {
    const found = scene(board.view().reader).find(({ id }) => id.endsWith('_t'))
    if (found?.matrix === undefined) throw new Error('No table')
    return { ...found, matrix: found.matrix }
  }
  const cells = (from: string, to = from) => {
    const corner = (name: string) => ({ row: name[1] === '0' ? 'names' : `r_${name[1]}`, column: `c_${name[0]}` })
    const found = chosenCells('b_t', frame().matrix, { at: corner(from), to: corner(to) } satisfies Range)
    if (found === undefined) throw new Error('No cells')
    return found
  }
  return { edit, frame, cells, seen: () => shownTable(frame().matrix).rows.map((row) => row.cells) }
}

test('choosing a part of a merged cell chooses all of it, and it counts as one', () => {
  const { cells, frame } = table()
  expect(cells('33')).toMatchObject({ atRow: 2, atColumn: 1, top: 2, bottom: 3, left: 1, right: 2, count: 1 })
  expect(cells('12', '22')).toMatchObject({ top: 2, bottom: 3, left: 0, right: 2, count: 3 })
  expect(cells('10', '12')).toMatchObject({ top: 0, bottom: 2, count: 3 })
  expect(cellBox(frame().matrix, { row: 'r_3', column: 'c_3' })).toEqual({ x: 100, y: 58, width: 200, height: 60 })
})
test('cells are merged and made separate again from the chosen ones', () => {
  const { cells, edit, seen } = table()
  expect([cells('11').merging(), cells('22').merging(), cells('10', '11').merging()]).toEqual([[], [], []])
  expect(cells('11').unmerging()).toEqual([])
  edit(cells('33').unmerging())
  expect(cells('33').count).toBe(1)
  edit(cells('12', '13').merging())
  expect(seen().map(([first]) => first)).toEqual([1, '10 20', null])
})

const copied = (cells: ReturnType<ReturnType<typeof table>['cells']>, isCut = false) => cells.copied(isCut)
test('copied cells are results for other programs and formulas for a table here', () => {
  const { cells, edit, seen, frame } = table()
  const clipboard = copied(cells('11', '31'))
  expect(clipboard.text).toBe('1\t2\t3')
  expect(clipboard.html).toContain('<td>3</td>')
  edit([{ edit: 'insertBoardRow', id: 'b_t', row: 'r_4', cells: [null, 5] }])
  edit(cells('14').pasted(clipboard).edits)
  expect(seen()[3]).toEqual([1, 2, 3])
  expect(typedIn(frame().matrix, { row: 'r_4', column: 'c_3' })).toBe('=A4+B4')
  edit(cells('34').pasted(copied(cells('31'), true)).edits)
  expect(typedIn(frame().matrix, { row: 'r_4', column: 'c_3' })).toBe('=A1+B1')
  // A formula in all of the chosen cells names other cells in each.
  edit([{ edit: 'setBoardCell', id: 'b_t', row: 'r_1', column: 'c_3', value: '=$A$1*A1' }])
  edit(cells('11', '14').pasted(copied(cells('31'))).edits)
  expect(typedIn(frame().matrix, { row: 'r_2', column: 'c_1' })).toBe('=$A$1*#REF!')
})
test('merged cells are pasted as merged cells, and as one cell to other programs', () => {
  const { cells, edit, frame } = table()
  const clipboard = copied(cells('22'))
  expect(clipboard.html).toContain('<td colspan="2" rowspan="2">Both</td>')
  edit(['r_4', 'r_5'].map((row) => ({ edit: 'insertBoardRow' as const, id: 'b_t', row })))
  edit(cells('14').pasted(clipboard).edits)
  expect(frame().matrix.merges).toHaveLength(2)
  expect(cells('25')).toMatchObject({ atRow: 4, atColumn: 0, count: 1 })
  // Where there already is one, the words go in and nothing else changes.
  edit(cells('22').pasted(clipboard).edits)
  expect(frame().matrix.merges).toHaveLength(2)
  edit(cells('11', '33').pasted({ html: '', text: 'x' }).edits)
  expect(contentMarks(frame())?.filter(({ text }) => text === 'x')).toHaveLength(6)
})
test('rows that a filter hides are not chosen, changed or copied with those around them', () => {
  const { cells, edit, frame, seen } = table()
  edit([
    { edit: 'unmergeBoardCells', id: 'b_t', from: { row: 'r_2', column: 'c_2' }, to: { row: 'r_3', column: 'c_3' } },
    { edit: 'setBoardCell', id: 'b_t', row: 'r_3', column: 'c_2', value: '=A3+1' },
    { edit: 'filterBoardTable', id: 'b_t', column: 'c_1', test: 'is', value: 10 },
    { edit: 'filterBoardTable', id: 'b_t', column: 'c_1', test: null },
    { edit: 'insertBoardRow', id: 'b_t', row: 'r_4', cells: [1, 'last', null] },
    { edit: 'filterBoardTable', id: 'b_t', column: 'c_1', test: 'is', value: 1 },
  ])
  const chosen = cells('11', '14')
  expect(chosen).toMatchObject({ rowIds: ['r_1', 'r_4'], count: 2 })
  expect(chosen.merging()).toEqual([])
  expect(cells('11', '24').copied().text).toBe('1\t2\n1\tlast')
  expect(cellBox(frame().matrix, { row: 'r_4', column: 'c_1' })).toMatchObject({ y: 58 })
  edit(chosen.styled({ bold: true }))
  expect(frame().matrix.rows.map(({ looks }) => looks?.[0]?.bold)).toEqual([true, undefined, undefined, true])
  // Pasted below the last row in sight, there are new rows, and none is written over out of sight.
  edit(cells('31').pasted({ html: '', text: 'x\ny\nz' }).edits)
  expect(seen().map((row) => row[2])).toEqual(['x', null, null, 'y', 'z'])
  edit(cells('21', '24').cleared())
  expect(seen().map((row) => row[1])).toEqual([null, 'Both', 21, null, null])
})
test('a formula moves by the rows of the whole table, also past hidden ones', () => {
  const { cells, edit, frame } = table()
  edit([
    { edit: 'insertBoardRow', id: 'b_t', row: 'r_4', cells: [1, 5, null] },
    { edit: 'filterBoardTable', id: 'b_t', column: 'c_1', test: 'is', value: 1 },
  ])
  edit(cells('34').pasted(cells('31').copied()).edits)
  expect(typedIn(frame().matrix, { row: 'r_4', column: 'c_3' })).toBe('=A4+B4')
})

test('what only looks like copied cells is read as text', () => {
  const { cells } = table()
  for (const held of [
    '%',
    '{}',
    '[1]',
    'null',
    JSON.stringify({ typed: [[{ a: 1 }]], row: 0, column: 0, merges: [] }),
  ]) {
    const html = `<table data-agent-whiteboard-cells="${held === '%' ? held : encodeURIComponent(held)}"></table>`
    expect(cells('11').pasted({ html, text: 'plain' }).edits).toMatchObject([{ values: [['plain']] }])
  }
})
test('typing "=" makes a formula, and a quote before it makes text, which comes back as typed', () => {
  const { edit, frame, seen } = table()
  const at = { row: 'r_1', column: 'c_1' }
  edit([{ edit: 'setBoardCell', id: 'b_t', ...at, value: "'=1+1" }])
  expect(seen()[0]?.[0]).toBe('=1+1')
  expect(typedIn(frame().matrix, at)).toBe("'=1+1")
})
test('while a formula is written, a cell can be named after a sign and functions are offered', () => {
  expect(['=', '=A1+', '=SUM(', '=IF(A1, '].map(isNaming)).toEqual([true, true, true, true])
  expect(['', 'A+', '=A1', '=SUM(A1)'].map(isNaming)).toEqual([false, false, false, false])
  expect(functionsLike('=1+co')).toEqual(['COUNT', 'COUNTA', 'CONCAT'])
  expect(functionsLike('=A1')).toEqual([])
})
test('words in a field that goes away before they are saved are handed on once', () => {
  const lost: string[] = [],
    unsaved = new Unsaved((text) => lost.push(text)),
    field = {} as Element
  unsaved.watch(field)?.()
  unsaved.write('Twelve')
  const away = unsaved.watch(field)
  away?.()
  away?.()
  unsaved.write('Saved')
  unsaved.write(undefined)
  away?.()
  expect(lost).toEqual(['Twelve'])
})
