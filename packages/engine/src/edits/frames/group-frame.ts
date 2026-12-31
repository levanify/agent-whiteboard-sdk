import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { type Board, type BoardReader, groupId } from '../../model/frame.ts'
import { regroup } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

const groupIfAny = Schema.NullOr(groupId)
export const groupFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'groupFrame',
  role: 'editor',
  says: 'Put a frame in a group, or take it out with null. Give two or more frames the same group, an ID of your own such as g_1, and people select and move them together. A frame is in one group at most',
  input: record({ id: Schema.String, group: Schema.NullOr(Schema.String) }),
  stored: regroup,
  example: { id: 'b_1', group: 'g_1' },
  resolve: (state, { id, group }) => {
    const key = readAs(objectId, id),
      after = readAs(groupIfAny, group)
    if (Result.isFailure(key)) return refuse('invalid', 'Supply a frame ID')
    if (Result.isFailure(after)) return refuse('invalid', 'Name the group g_ followed by letters or digits')
    const item = state.frames.get(key.success)
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    return { kind: 'group' as const, id: item.id, before: item.group ?? null, after: after.success }
  },
})
