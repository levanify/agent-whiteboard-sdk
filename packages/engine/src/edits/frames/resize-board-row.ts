import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const resizeBoardRow = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'resizeBoardRow',
  role: 'editor',
  says: 'Make one row of a table higher or lower. The frame grows if it has to',
  stored: replaceTable,
  input: record({
    id: Schema.String.annotate({ description: 'The frame that holds the table' }),
    row: Schema.String.annotate({ description: 'The ID of the row, r_...' }),
    height: Schema.Finite.annotate({ description: 'In board units. One line of text needs about 28' }),
  }),
  example: { id: 'b_1', row: 'r_1', height: 30 },
  resolve: (state, { id, row, height }) =>
    tableChange(
      state,
      id,
      (table) => {
        if (table === undefined || !table.rows.some((r) => r.id === row)) return undefined
        return { ...table, rows: table.rows.map((r) => (r.id === row ? { ...r, height } : r)) }
      },
      { grows: true },
    ),
})
