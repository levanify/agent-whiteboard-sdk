import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { connector, edgeId } from '../../model/connector.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { edgeChange, isDiscussed } from '../undo/restore-connector.ts'

export const disconnectFrames = defineEdit<BoardReader, Board>()({
  ...edgeChange,
  name: 'disconnectFrames',
  role: 'editor',
  says: 'Delete a connector that has no comments. Delete those first, in the same batch',
  input: record({ id: Schema.String }),
  stored: record({ before: connector, after: Schema.Null }),
  example: { id: 'e_1' },
  resolve: (state, { id }) => {
    const key = readAs(edgeId, id),
      before = Result.isSuccess(key) ? state.edges.get(key.success) : undefined
    if (before === undefined) return refuse('deleted', 'Choose an existing connector')
    return isDiscussed(state, before.id) ? refuse('invalid', 'Delete its comments first') : { before, after: null }
  },
})
