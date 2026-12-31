import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { exactly } from '../../kernel/define/exactly.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { imported } from '../../model/flow.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { flowChange } from '../undo/restore-flow.ts'
import { freshIds, groupOf, placed } from './insert-frames.ts'

export const duplicateFrames = defineEdit<BoardReader, Board>()({
  ...flowChange,
  name: 'duplicateFrames',
  role: 'editor',
  says: 'Copy frames of this board with all that is in them, pictures too, and the connectors between them. An ID can also be a line that is attached to one frame or to none. x and y give the top left of the copy. It stands on the board itself, not in another frame',
  refuses: [...flowChange.refuses, 'deleted'],
  input: exactly({
    ids: Schema.Array(Schema.String).check(Schema.isMinLength(1), Schema.isMaxLength(1_000)),
    x: Schema.Finite,
    y: Schema.Finite,
  }),
  stored: imported,
  example: { ids: ['b_1', 'b_2'], x: 400, y: 0 },
  resolve: (state, { ids, x, y }, context) => {
    const group = groupOf(state, ids)
    if (group === undefined) return refuse('deleted', 'Choose existing frames and connectors')
    const copy = freshIds(group, () => context.ids.next(), state)
    return isRefusal(copy) ? copy : placed(copy, x, y)
  },
})
