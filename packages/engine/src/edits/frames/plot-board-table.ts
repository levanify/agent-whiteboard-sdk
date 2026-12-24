import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import { plotKind } from '../../model/matrix.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const plotBoardTable = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'plotBoardTable',
  role: 'editor',
  says: 'Plot two selected table columns in this frame',
  stored: replaceTable,
  input: record({ id: z.string(), kind: plotKind, labels: z.string(), values: z.string() }),
  example: { id: 'b_1', kind: 'column', labels: 'c_1', values: 'c_2' },
  resolve: (state, { id, ...plot }) =>
    tableChange(state, id, (table) => (table === undefined ? undefined : { ...table, plot })),
})
