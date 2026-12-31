import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import { moved } from '../../model/rearrange.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const moveBoardColumn = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'moveBoardColumn',
  role: 'editor',
  says: 'Move a column of a table before another column, or to the end',
  stored: replaceTable,
  input: record({ id: Schema.String, column: Schema.String, before: Schema.NullOr(Schema.String) }),
  example: { id: 'b_1', column: 'c_3', before: 'c_1' },
  resolve: (state, { id, column, before }) =>
    tableChange(state, id, (table) => {
      const from = table?.columns.findIndex((one) => one.id === column) ?? -1,
        others = table?.columns.filter((one) => one.id !== column) ?? [],
        at = before === null ? others.length : others.findIndex((one) => one.id === before)
      if (table === undefined || from < 0 || at < 0) return undefined
      return moved(table, 'columns', from, at)
    }),
})
