import { defineEdit } from '../../kernel/define/edit.ts'
import { pruned, removal, replaceBranches } from '../../model/branch-change.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const deleteBranch = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'deleteBranch',
  role: 'editor',
  says: 'Delete a branch of a mind map with all that hangs on it. Without its last branch a frame is a plain one again',
  input: removal,
  stored: replaceBranches,
  resolve: pruned,
  example: { id: 'b_1', branch: 'n_2' },
})
