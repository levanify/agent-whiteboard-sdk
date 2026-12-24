import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { connector, edgeId } from '../../model/connector.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { edgeChange } from '../undo/restore-connector.ts'

export const disconnectFrames = defineEdit<BoardReader, Board>()({
  ...edgeChange,
  name: 'disconnectFrames',
  role: 'editor',
  says: 'Delete a connector',
  input: record({ id: z.string() }),
  stored: record({ before: connector, after: z.null() }),
  example: { id: 'e_1' },
  resolve: (state, { id }) => {
    const key = edgeId.safeParse(id),
      before = key.success ? state.edges.get(key.data) : undefined
    return before === undefined ? refuse('deleted', 'Choose an existing connector') : { before, after: null }
  },
})
