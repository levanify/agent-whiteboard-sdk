import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import { moved } from '../../model/rearrange.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const moveBoardRow = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'moveBoardRow',
  role: 'editor',
  says: 'Move a row of a table before another row, or to the end',
  stored: replaceTable,
  input: record({ id: Schema.String, row: Schema.String, before: Schema.NullOr(Schema.String) }),
  example: { id: 'b_1', row: 'r_3', before: 'r_1' },
  resolve: (state, { id, row, before }) =>
    tableChange(state, id, (table) => {
      const from = table?.rows.findIndex((one) => one.id === row) ?? -1,
        others = table?.rows.filter((one) => one.id !== row) ?? [],
        at = before === null ? others.length : others.findIndex((one) => one.id === before)
      return table === undefined || from < 0 || at < 0 ? undefined : moved(table, 'rows', from, at)
    }),
})
