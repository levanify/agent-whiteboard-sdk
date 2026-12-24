import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { visibility } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const hideFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'hideFrame',
  role: 'editor',
  says: 'Leave a frame out while people present the board, or show it again. It stays on the board',
  input: record({ id: z.string(), hidden: z.boolean() }),
  stored: visibility,
  example: { id: 'b_1', hidden: true },
  resolve: (state, input) => {
    const key = objectId.safeParse(input.id)
    if (!key.success) return refuse('invalid', 'Supply a frame ID')
    const item = state.frames.get(key.data)
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    return visibility.parse({ kind: 'hidden', id: item.id, before: item.hidden ?? false, after: input.hidden })
  },
})
