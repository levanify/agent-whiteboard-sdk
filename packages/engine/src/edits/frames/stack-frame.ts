import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { type Board, type BoardReader, heldBy, siblings } from '../../model/frame.ts'
import { stack } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const stackFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'stackFrame',
  role: 'editor',
  says: 'Put a frame in front of (above) or behind (below) another one with the same parent. It does not move on the board',
  input: record({ id: Schema.String, relativeTo: Schema.String, position: Schema.Literals(['above', 'below']) }),
  stored: stack,
  example: { id: 'b_2', relativeTo: 'b_1', position: 'below' },
  resolve: (state, input) => {
    const id = readAs(objectId, input.id),
      target = readAs(objectId, input.relativeTo)
    if (Result.isFailure(id) || Result.isFailure(target)) return refuse('invalid', 'Supply two frame IDs')
    const frame = state.frames.get(id.success),
      relative = state.frames.get(target.success)
    if (frame === undefined || relative === undefined) return refuse('deleted', 'Choose existing frames')
    if (frame.parent !== relative.parent || frame === relative)
      return refuse('invalid', 'Choose two different frames that are in the same frame, or in none')
    const held = heldBy([relative])
    if (held !== undefined) return held
    const before = siblings(state, frame.parent)
    const after = before.filter((key) => key !== frame.id)
    after.splice(after.indexOf(relative.id) + (input.position === 'above' ? 1 : 0), 0, frame.id)
    return mustBe(stack, { kind: 'stack', id: frame.id, before, after })
  },
})
