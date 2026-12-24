import { defineEdit } from '../../kernel/define/edit.ts'
import { naming, renamed, replaceBranches } from '../../model/branch-change.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const renameBranch = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'renameBranch',
  role: 'editor',
  says: 'Change the label of a branch of a mind map',
  input: naming,
  stored: replaceBranches,
  resolve: renamed,
  example: { id: 'b_1', branch: 'n_2', label: 'Pricing' },
})
