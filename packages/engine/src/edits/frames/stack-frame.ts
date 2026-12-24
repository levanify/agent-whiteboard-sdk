import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { type Board, type BoardReader, siblings } from '../../model/frame.ts'
import { stack } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const stackFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'stackFrame',
  role: 'editor',
  says: 'Move a frame above or below a sibling',
  input: record({ id: z.string(), relativeTo: z.string(), position: z.enum(['above', 'below']) }),
  stored: stack,
  example: { id: 'b_2', relativeTo: 'b_1', position: 'below' },
  resolve: (state, input) => {
    const id = objectId.safeParse(input.id),
      target = objectId.safeParse(input.relativeTo)
    if (!id.success || !target.success) return refuse('invalid', 'Supply two frame IDs')
    const frame = state.frames.get(id.data),
      relative = state.frames.get(target.data)
    if (frame === undefined || relative === undefined) return refuse('deleted', 'Choose existing frames')
    if (frame.parent !== relative.parent || frame === relative) return refuse('invalid', 'Choose distinct siblings')
    if (relative.locked) return refuse('locked', 'Unlock the reference frame first')
    const before = siblings(state, frame.parent)
    const after = before.filter((key) => key !== frame.id)
    after.splice(after.indexOf(relative.id) + (input.position === 'above' ? 1 : 0), 0, frame.id)
    return stack.parse({ kind: 'stack', id: frame.id, before, after })
  },
})
