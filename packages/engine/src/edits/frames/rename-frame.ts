import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { rename } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const renameFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'renameFrame',
  role: 'editor',
  says: 'Change only the frame label',
  stored: rename,
  input: z.strictObject({ id: z.string(), label: z.string().max(32767) }),
  example: { id: 'b_1', label: 'Review' },
  resolve: (state, input) => {
    const id = objectId.safeParse(input.id)
    if (!id.success) return refuse('invalid', 'Supply a frame ID')
    const item = state.frames.get(id.data)
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    return rename.parse({ kind: 'label', id: item.id, before: item.label, after: input.label })
  },
})
