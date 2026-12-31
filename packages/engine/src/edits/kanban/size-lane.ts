import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { isRefusal } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { existing } from '../../model/kanban.ts'
import { lanesSized } from '../../model/lane-size.ts'
import { rework, reworking } from '../../model/rework.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const sizeLane = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'sizeLane',
  role: 'editor',
  says: 'Make a swimlane wider or higher. The lanes after it make room, and all lanes stay equally long. With the ID of the frame around them, the last lane takes the difference',
  stored: rework,
  input: record({
    id: Schema.String,
    width: Schema.optional(Schema.Finite.check(Schema.isGreaterThan(0))),
    height: Schema.optional(Schema.Finite.check(Schema.isGreaterThan(0))),
  }),
  example: { id: 'b_2', height: 240 },
  resolve: (state, { id, width, height }) => {
    const item = existing(state, id)
    if (isRefusal(item)) return item
    const sized = lanesSized(state, item.id, { ...(width && { width }), ...(height && { height }) })
    return isRefusal(sized) ? sized : reworking(state, sized.frames, [sized.target])
  },
})
