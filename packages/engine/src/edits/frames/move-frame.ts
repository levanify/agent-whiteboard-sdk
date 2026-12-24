import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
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
  input: z.strictObject({ id: z.string(), x: z.number(), y: z.number() }),
  example: { id: 'b_1', x: 80, y: 40 },
  resolve: (state, input) => {
    const id = objectId.safeParse(input.id)
    if (!id.success) return refuse('invalid', 'Supply a frame ID')
    const item = state.frames.get(id.data)
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    return locate(state, item, item.parent, input)
  },
})
