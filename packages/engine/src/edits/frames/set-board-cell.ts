import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import { inputValue } from '../../model/matrix.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const setBoardCell = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'setBoardCell',
  role: 'editor',
  says: 'Set one cell by stable row and column ID',
  stored: replaceTable,
  input: record({ id: z.string(), row: z.string(), column: z.string(), value: inputValue }),
  example: { id: 'b_1', row: 'r_1', column: 'c_1', value: 'West' },
  resolve: (state, { id, row, column, value }) =>
    tableChange(state, id, (table) => {
      if (table === undefined || !table.rows.some((r) => r.id === row)) return undefined
      const index = table.columns.findIndex((c) => c.id === column)
      if (index < 0) return undefined
      return {
        ...table,
        rows: table.rows.map((r) =>
          r.id === row ? { ...r, cells: r.cells.map((cell, i) => (i === index ? value : cell)) } : r,
        ),
      }
    }),
})
