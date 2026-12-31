import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { exactly } from '../../kernel/define/exactly.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { locate, relocate } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const moveFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'moveFrame',
  role: 'editor',
  says: 'Move the top left corner of a frame to a point on the board. What is in the frame goes along. Points are on the board also for a frame that has a parent',
  stored: relocate,
  input: exactly({ id: Schema.String, x: Schema.Finite, y: Schema.Finite }),
  example: { id: 'b_1', x: 80, y: 40 },
  resolve: (state, input) => {
    const id = readAs(objectId, input.id)
    if (Result.isFailure(id)) return refuse('invalid', 'Supply a frame ID')
    const item = state.frames.get(id.success)
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    return locate(state, item, item.parent, input)
  },
})
