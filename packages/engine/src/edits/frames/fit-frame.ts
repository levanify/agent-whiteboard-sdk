import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { type Board, type BoardReader, called } from '../../model/frame.ts'
import { existing } from '../../model/kanban.ts'
import { fit, fitted, fitting, grown, notFitting, sectionRoom } from '../../model/section.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const fitFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'fitFrame',
  role: 'editor',
  says: 'Give a section, or another frame with frames in it, just the size that its contents need. The contents stay where they are on the board. growFrame lets it get larger by itself from then on',
  input: record({
    id: Schema.String,
    room: Schema.optional(
      Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1000)).annotate({
        description: `The space between its sides and what is in it, ${sectionRoom} if left out`,
      }),
    ),
    only: Schema.optional(
      Schema.Literal('larger').annotate({
        description: 'Only get larger, and only on the sides where something is near the side or reaches over it',
      }),
    ),
  }),
  stored: fit,
  example: { id: 'b_1' },
  resolve: (state, { id, room = sectionRoom, only }) => {
    const item = existing(state, id)
    if (isRefusal(item)) return item
    const no = notFitting(state, item)
    if (no !== undefined) return no
    if (!state.children.has(item.id))
      return refuse('invalid', `Nothing is in ${called(item)}. Put frames into it with reparentFrame first`)
    const after = only === undefined ? fitted(state, item, room) : grown(state, item, room, Math.min(room, 24))
    if (after === undefined)
      return refuse(
        'invalid',
        only === undefined
          ? `All that is in ${called(item)} is hidden, or too far away`
          : `${called(item)} has room for all that is in it already`,
      )
    return fitting(item, after, only && 'grow')
  },
})
