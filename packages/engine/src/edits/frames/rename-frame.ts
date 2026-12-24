import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { relabel, rename, rewrite } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

const changes = z.discriminatedUnion('kind', [rename, rewrite])
export const renameFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'renameFrame',
  role: 'editor',
  says: 'Change only the frame label. Parts of it that look different and stay, keep their look',
  stored: changes,
  input: z.strictObject({ id: z.string(), label: z.string().max(32767) }),
  example: { id: 'b_1', label: 'Review' },
  resolve: (state, input) => {
    const id = objectId.safeParse(input.id)
    if (!id.success) return refuse('invalid', 'Supply a frame ID')
    const item = state.frames.get(id.data)
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    return changes.parse(relabel(item, input.label))
  },
})
