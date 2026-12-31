import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { exactly } from '../../kernel/define/exactly.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { ancestry, type Board, type BoardReader, called, origin } from '../../model/frame.ts'
import { locate, relocate } from '../../model/frame-change.ts'
import { kanbanOf } from '../../model/kanban.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

const parentIfAny = Schema.NullOr(objectId)
export const reparentFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'reparentFrame',
  role: 'editor',
  says: 'Put a frame into another one, so that it moves with it and is clipped by it, or take it out with parent null. It stays at the same place on the board',
  stored: relocate,
  input: exactly({ id: Schema.String, parent: Schema.NullOr(Schema.String) }),
  example: { id: 'b_1', parent: null },
  resolve: (state, input) => {
    const id = readAs(objectId, input.id)
    if (Result.isFailure(id)) return refuse('invalid', 'Supply a frame ID')
    const item = state.frames.get(id.success)
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    const chain = ancestry(state, item.id)
    if (isRefusal(chain)) return chain
    const parent = readAs(parentIfAny, input.parent)
    const into = Result.getOrUndefined(parent),
      among = into && kanbanOf(state, into)
    if (item.lane !== undefined && among !== null && (among?.way !== item.lane || among.board?.id !== into))
      return refuse('invalid', `${called(item)} is a swimlane. It can only go into a frame with lanes like it`)
    return Result.isSuccess(parent)
      ? locate(state, item, parent.success, origin(chain))
      : refuse('invalid', 'Supply a frame ID or null')
  },
})
