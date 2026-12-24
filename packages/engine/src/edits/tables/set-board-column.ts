import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import type { MatrixInput } from '../../model/matrix.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const setBoardColumn = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'setBoardColumn',
  role: 'editor',
  says: 'Rename a column of a table or change its width',
  stored: replaceTable,
  input: record({ id: z.string(), column: z.string(), label: z.string().optional(), width: z.number().optional() }),
  example: { id: 'b_1', column: 'c_2', width: 160 },
  resolve: (state, { id, column, label, width }) =>
    tableChange(
      state,
      id,
      (table) => {
        if (!table?.columns.some((one) => one.id === column)) return undefined
        if (label?.trim() === '') return refuse('invalid', 'Give the column a name')
        const columns: MatrixInput['columns'] = table.columns
        return {
          ...table,
          columns: columns.map((one) =>
            one.id === column ? { id: one.id, label: label ?? one.label, width: width ?? one.width } : one,
          ),
        }
      },
      { grows: true },
    ),
})
