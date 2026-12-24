import { defineEdit } from '../../kernel/define/edit.ts'
import { addition, insertBranch, replaceBranches } from '../../model/branch-change.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const addBranch = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'addBranch',
  role: 'editor',
  says: 'Add a labeled branch at a sibling position',
  input: addition,
  stored: replaceBranches,
  resolve: insertBranch,
  example: { id: 'b_1', parent: null, position: 0, label: 'Task' },
})
