import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { exactly } from '../../kernel/define/exactly.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { lock } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const lockFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'lockFrame',
  role: 'editor',
  says: 'Lock a frame, so that nobody can move or change it or what is in it, or unlock it',
  stored: lock,
  input: exactly({ id: Schema.String, locked: Schema.Boolean }),
  example: { id: 'b_1', locked: true },
  resolve: (state, input) => {
    const id = readAs(objectId, input.id)
    if (Result.isFailure(id)) return refuse('invalid', 'Supply a frame ID')
    const item = state.frames.get(id.success)
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    return mustBe(lock, { kind: 'locked', id: item.id, before: item.locked, after: input.locked })
  },
})
