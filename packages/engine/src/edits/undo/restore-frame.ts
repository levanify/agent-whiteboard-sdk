import { defineInverse, undoWith, type Inverse } from '../../kernel/define/edit.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { applyFrame, change, checkFrame, frameTouches, type Change } from '../../model/frame-change.ts'

export const frameChange = Object.freeze({
  version: 1, check: checkFrame, touches: frameTouches,
  refuses: ['invalid', 'locked', 'deleted', 'changed_since'] as const,
  apply: (state: Board, edit: Change) => undoWith(restoreFrame, applyFrame(state, edit)),
})
export const restoreFrame: Inverse<BoardReader, Board, 'restoreFrame', Change> = defineInverse<BoardReader, Board>()({
  ...frameChange, name: 'restoreFrame', stored: change,
})
