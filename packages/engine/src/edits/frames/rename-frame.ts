import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { exactly } from '../../kernel/define/exactly.ts'
import { isUpTo } from '../../kernel/define/formats.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { oneBy } from '../../kernel/define/one-by.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { relabel, rename, rewrite } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

const changes = oneBy('kind', [rename, rewrite])
export const renameFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'renameFrame',
  role: 'editor',
  says: 'Change only the frame label. Parts of it that look different and stay, keep their look',
  stored: changes,
  input: exactly({ id: Schema.String, label: Schema.String.check(isUpTo(32767)) }),
  example: { id: 'b_1', label: 'Review' },
  resolve: (state, input) => {
    const id = readAs(objectId, input.id)
    if (Result.isFailure(id)) return refuse('invalid', 'Supply a frame ID')
    const item = state.frames.get(id.success)
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    return mustBe(changes, relabel(item, input.label))
  },
})
