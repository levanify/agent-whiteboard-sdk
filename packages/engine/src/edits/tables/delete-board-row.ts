import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import { without } from '../../model/rearrange.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const deleteBoardRow = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'deleteBoardRow',
  role: 'editor',
  says: 'Delete one row of a table',
  stored: replaceTable,
  input: record({ id: Schema.String, row: Schema.String }),
  example: { id: 'b_1', row: 'r_2' },
  resolve: (state, { id, row }) =>
    tableChange(
      state,
      id,
      (table) => {
        if (table === undefined || !table.rows.some((one) => one.id === row)) return undefined
        if (table.rows.length === 1) return refuse('invalid', 'A table keeps at least one row')
        const { merges: _merges, ...rest } = table
        return { ...rest, ...without(table, 'rows', row) }
      },
      { grows: true },
    ),
})
