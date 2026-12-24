import { defineEdit } from '../../kernel/define/edit.ts'
import { arrange, arrangement, selection } from '../../model/arrangement.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const arrangeFrames = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'arrangeFrames',
  role: 'editor',
  says: 'Line frames up along x or y at their start, center or end, or spread them with equal gaps. To place a whole diagram use layoutFrames',
  input: selection,
  stored: arrangement,
  resolve: arrange,
  example: { ids: ['b_1', 'b_2'], axis: 'x', mode: 'center' },
})
