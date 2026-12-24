import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import { inputValue } from '../../model/matrix.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const setBoardTable = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'setBoardTable',
  role: 'editor',
  says: 'Set the complete native table on a frame',
  stored: replaceTable,
  input: record({
    id: z.string(),
    columns: z
      .array(record({ id: z.string(), label: z.string(), width: z.number() }))
      .min(1)
      .max(32)
      .readonly(),
    rows: z
      .array(record({ id: z.string(), height: z.number(), cells: z.array(inputValue).min(1).max(32).readonly() }))
      .min(1)
      .max(256)
      .readonly(),
  }),
  example: {
    id: 'b_1',
    columns: [{ id: 'c_1', label: 'City', width: 90 }],
    rows: [{ id: 'r_1', height: 24, cells: ['East'] }],
  },
  resolve: (state, { id, columns, rows }) => tableChange(state, id, () => ({ columns, rows })),
})
