import { defineEdit } from '../../kernel/define/edit.ts'
import { addition, insertBranch, replaceBranches } from '../../model/branch-change.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const addBranch = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'addBranch',
  role: 'editor',
  says: 'Add a branch to the mind map of a frame. Parent null puts it at the frame itself, and position 0 is the first among its siblings. With an ID of your own in branch, later edits of the batch can hang others on it',
  input: addition,
  stored: replaceBranches,
  resolve: insertBranch,
  example: { id: 'b_1', parent: null, position: 0, label: 'Task', branch: 'n_task' },
})
