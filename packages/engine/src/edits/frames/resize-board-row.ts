import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const resizeBoardRow = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'resizeBoardRow',
  role: 'editor',
  says: 'Resize one table row in world units',
  stored: replaceTable,
  input: record({ id: z.string(), row: z.string(), height: z.number() }),
  example: { id: 'b_1', row: 'r_1', height: 30 },
  resolve: (state, { id, row, height }) =>
    tableChange(state, id, (table) => {
      if (table === undefined || !table.rows.some((r) => r.id === row)) return undefined
      return { ...table, rows: table.rows.map((r) => (r.id === row ? { ...r, height } : r)) }
    }),
})
