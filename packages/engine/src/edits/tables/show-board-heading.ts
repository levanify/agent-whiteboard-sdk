import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const showBoardHeading = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'showBoardHeading',
  role: 'editor',
  says: 'Show or hide the row with the column names of a table',
  stored: replaceTable,
  input: record({ id: Schema.String, shown: Schema.Boolean }),
  example: { id: 'b_1', shown: false },
  resolve: (state, { id, shown }) =>
    tableChange(
      state,
      id,
      (table) => {
        if (table === undefined) return undefined
        const { heading: _heading, ...rest } = table
        return shown ? rest : { ...rest, heading: false }
      },
      { grows: true },
    ),
})
