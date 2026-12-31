import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { visibility } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const hideFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'hideFrame',
  role: 'editor',
  says: 'Leave a frame out while people present the board, or show it again. It stays on the board',
  input: record({ id: Schema.String, hidden: Schema.Boolean }),
  stored: visibility,
  example: { id: 'b_1', hidden: true },
  resolve: (state, input) => {
    const key = readAs(objectId, input.id)
    if (Result.isFailure(key)) return refuse('invalid', 'Supply a frame ID')
    const item = state.frames.get(key.success)
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    return mustBe(visibility, { kind: 'hidden', id: item.id, before: item.hidden ?? false, after: input.hidden })
  },
})
