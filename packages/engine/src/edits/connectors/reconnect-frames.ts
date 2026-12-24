import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { connector, edgeId, portInput } from '../../model/connector.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { edgeChange } from '../undo/restore-connector.ts'

export const reconnectFrames = defineEdit<BoardReader, Board>()({
  ...edgeChange,
  name: 'reconnectFrames',
  role: 'editor',
  says: 'Replace both port references of a connector',
  input: record({ id: z.string(), from: portInput, to: portInput }),
  stored: record({ before: connector, after: connector }),
  example: { id: 'e_1', from: { id: 'b_1', side: 'top' }, to: { id: 'b_2', side: 'bottom' } },
  resolve: (state, input) => {
    const id = edgeId.safeParse(input.id)
    if (!id.success) return refuse('invalid', 'Supply a connector ID')
    const before = state.edges.get(id.data)
    if (before === undefined) return refuse('deleted', 'Choose an existing connector')
    const result = connector.safeParse({ ...before, ...input })
    return result.success ? { before, after: result.data } : refuse('invalid', 'Supply valid endpoint IDs')
  },
})
