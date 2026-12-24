import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { connector, portInput } from '../../model/connector.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { edgeChange } from '../undo/restore-connector.ts'

export const connectFrames = defineEdit<BoardReader, Board>()({
  ...edgeChange,
  name: 'connectFrames',
  role: 'editor',
  says: 'Connect two frame ports with a labeled arrow',
  input: record({ from: portInput, to: portInput, label: z.string().max(32767) }),
  stored: record({ before: z.null(), after: connector }),
  example: { from: { id: 'b_1', side: 'right' }, to: { id: 'b_2', side: 'left' }, label: 'Next' },
  resolve: (_state, input, context) => {
    const id = 'e_' + context.ids.next().replace(/[^a-zA-Z0-9]/g, '')
    const result = connector.safeParse({ id, ...input })
    return result.success ? { before: null, after: result.data } : refuse('invalid', 'Supply valid endpoint IDs')
  },
})
