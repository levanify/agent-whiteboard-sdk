import { defineEdit } from '../../kernel/define/edit.ts'
import { look, replaceBranches, restyled } from '../../model/branch-change.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const styleBranch = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'styleBranch',
  role: 'editor',
  says: 'Fold or unfold a branch of a mind map, or give it a colour or bold letters. Without a branch it does so for all of them, so that collapsed true folds the whole map. Everybody sees it folded, and read_board still tells all that is in it',
  input: look,
  stored: replaceBranches,
  resolve: restyled,
  example: { id: 'b_1', branch: 'n_2', collapsed: true, colour: '#e0457b' },
})
