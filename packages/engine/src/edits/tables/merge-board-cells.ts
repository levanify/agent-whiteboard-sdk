import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { changeCells } from '../../model/formula/references.ts'
import { shownTable } from '../../model/formula/results.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import { mostMerges } from '../../model/matrix.ts'
import { isIn, mergedBlocks, touches } from '../../model/merges.ts'
import { blockOf, corner } from '../../model/table-block.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const mergeBoardCells = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'mergeBoardCells',
  role: 'editor',
  says: 'Make a block of table cells one cell. All that they say stays, one after the other, in the first of them. The names of columns cannot be merged',
  stored: replaceTable,
  input: record({ id: Schema.String, from: corner, to: corner.annotate({ description: 'The opposite corner' }) }),
  example: { id: 'b_1', from: { row: 'r_1', column: 'c_1' }, to: { row: 'r_2', column: 'c_1' } },
  resolve: (state, { id, from, to }) =>
    tableChange(state, id, (table) => {
      const block = table && blockOf(table, from, to)
      if (table === undefined || block === undefined) return undefined
      const { top, bottom, left, right } = block
      if (top === bottom && left === right) return refuse('invalid', 'Choose two cells or more to merge')
      const blocks = mergedBlocks(table),
        parts = blocks.filter((one) => touches(one, block))
      if (parts.some((one) => !isIn(one.top, one.left, block) || !isIn(one.bottom, one.right, block)))
        return refuse(
          'invalid',
          'These cells hold a part of another merged cell. Choose all of it, or unmerge it first',
        )
      if (blocks.length - parts.length >= mostMerges)
        return refuse('invalid', `A table holds at most ${mostMerges} merged cells`)
      const shown = shownTable(table),
        full = table.rows.flatMap(({ cells }, row) =>
          cells.flatMap((cell, column) =>
            isIn(row, column, block) && cell !== null && cell !== ''
              ? [{ cell, says: shown.rows[row]?.cells[column] ?? '' }]
              : [],
          ),
        ),
        [only] = full
      const all = full.length < 2 ? (only?.cell ?? null) : full.map(({ says }) => String(says)).join(' ')
      if (typeof all === 'string' && all.length > 2000)
        return refuse('invalid', 'Together these cells say more than one cell can hold. Shorten them first')
      const [row, toRow] = [table.rows[top]?.id ?? '', table.rows[bottom]?.id ?? ''],
        [column, toColumn] = [table.columns[left]?.id ?? '', table.columns[right]?.id ?? '']
      const [columnIds, rowIds] = [
        new Set<string>(table.columns.slice(left, right + 1).map((one) => one.id)),
        new Set<string>(table.rows.slice(top, bottom + 1).map((one) => one.id)),
      ]
      /** A formula that names one of these cells names the first of them from now on. */
      const renamed = <Held extends typeof all>(cell: Held) =>
        typeof cell === 'object' && cell !== null
          ? {
              formula: changeCells(cell.formula, {
                cell: (at) => (columnIds.has(at.column) && rowIds.has(at.row) ? { column, row } : at),
              }),
            }
          : cell
      return {
        ...table,
        rows: table.rows.map((one, down) => ({
          ...one,
          cells: one.cells.map((cell, across) =>
            renamed(isIn(down, across, block) ? (down === top && across === left ? all : null) : cell),
          ),
        })),
        merges: [
          ...(table.merges ?? []).filter((_, at) => {
            const old = blocks[at]
            return old === undefined || !parts.includes(old)
          }),
          { row, column, toRow, toColumn },
        ],
      }
    }),
})
