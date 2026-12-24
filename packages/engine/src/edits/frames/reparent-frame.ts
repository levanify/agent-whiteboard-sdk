import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { ancestry, type Board, type BoardReader, called, origin } from '../../model/frame.ts'
import { locate, relocate } from '../../model/frame-change.ts'
import { kanbanOf } from '../../model/kanban.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const reparentFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'reparentFrame',
  role: 'editor',
  says: 'Put a frame into another one, so that it moves with it and is clipped by it, or take it out with parent null. It stays at the same place on the board',
  stored: relocate,
  input: z.strictObject({ id: z.string(), parent: z.string().nullable() }),
  example: { id: 'b_1', parent: null },
  resolve: (state, input) => {
    const id = objectId.safeParse(input.id)
    if (!id.success) return refuse('invalid', 'Supply a frame ID')
    const item = state.frames.get(id.data)
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    const chain = ancestry(state, item.id)
    if (isRefusal(chain)) return chain
    const parent = objectId.nullable().safeParse(input.parent)
    const among = parent.data && kanbanOf(state, parent.data)
    if (item.lane !== undefined && among !== null && (among?.way !== item.lane || among.board?.id !== parent.data))
      return refuse('invalid', `${called(item)} is a swimlane. It can only go into a frame with lanes like it`)
    return parent.success
      ? locate(state, item, parent.data, origin(chain))
      : refuse('invalid', 'Supply a frame ID or null')
  },
})
