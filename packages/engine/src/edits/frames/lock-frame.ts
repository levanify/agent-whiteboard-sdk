import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { lock } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const lockFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'lockFrame',
  role: 'editor',
  says: 'Lock a frame, so that nobody can move or change it or what is in it, or unlock it',
  stored: lock,
  input: z.strictObject({ id: z.string(), locked: z.boolean() }),
  example: { id: 'b_1', locked: true },
  resolve: (state, input) => {
    const id = objectId.safeParse(input.id)
    if (!id.success) return refuse('invalid', 'Supply a frame ID')
    const item = state.frames.get(id.data)
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    return lock.parse({ kind: 'locked', id: item.id, before: item.locked, after: input.locked })
  },
})
