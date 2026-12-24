import { defineEdit } from '../../kernel/define/edit.ts'
import { arrange, arrangement, selection } from '../../model/arrangement.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const arrangeFrames = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'arrangeFrames',
  role: 'editor',
  says: 'Align grouped frame bounds or distribute equal gaps',
  input: selection,
  stored: arrangement,
  resolve: arrange,
  example: { ids: ['b_1', 'b_2'], axis: 'x', mode: 'center' },
})
