import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import { plotWithout } from '../../model/matrix.ts'
import { without } from '../../model/rearrange.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const deleteBoardColumn = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'deleteBoardColumn',
  role: 'editor',
  says: 'Delete one column of a table. A chart in this frame goes on without it',
  stored: replaceTable,
  input: record({ id: Schema.String, column: Schema.String }),
  example: { id: 'b_1', column: 'c_2' },
  resolve: (state, { id, column }) =>
    tableChange(
      state,
      id,
      (table) => {
        const at = table?.columns.findIndex((one) => one.id === column) ?? -1
        if (table === undefined || at < 0) return undefined
        if (table.columns.length === 1) return refuse('invalid', 'A table keeps at least one column')
        const { plot, merges: _merges, filter = [], ...rest } = table,
          kept = filter.filter((one) => one.column !== column),
          next = plot && plotWithout(plot, column)
        return {
          ...rest,
          ...without(table, 'columns', column),
          ...(kept.length > 0 && { filter: kept }),
          ...(next && { plot: next }),
        }
      },
      { grows: true },
    ),
})
