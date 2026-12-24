import { defineEdit } from '../../kernel/define/edit.ts'
import { insertBranch, movement, replaceBranches } from '../../model/branch-change.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const moveBranch = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'moveBranch',
  role: 'editor',
  says: 'Move a branch of a mind map, with all that hangs on it, to another parent or another place among its siblings',
  input: movement,
  stored: replaceBranches,
  resolve: insertBranch,
  example: { id: 'b_1', parent: null, position: 0, branch: 'n_2' },
})
