import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { type Board, type BoardReader, groupId } from '../../model/frame.ts'
import { regroup } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const groupFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'groupFrame',
  role: 'editor',
  says: 'Put a frame in a group, or take it out with null. Give two or more frames the same group, an ID of your own such as g_1, and people select and move them together. A frame is in one group at most',
  input: record({ id: z.string(), group: z.string().nullable() }),
  stored: regroup,
  example: { id: 'b_1', group: 'g_1' },
  resolve: (state, { id, group }) => {
    const key = objectId.safeParse(id),
      after = groupId.nullable().safeParse(group)
    if (!key.success) return refuse('invalid', 'Supply a frame ID')
    if (!after.success) return refuse('invalid', 'Name the group g_ followed by letters or digits')
    const item = state.frames.get(key.data)
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    return { kind: 'group' as const, id: item.id, before: item.group ?? null, after: after.data }
  },
})
