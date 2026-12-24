import { defineEdit } from '../../kernel/define/edit.ts'
import { laidOut, mapLook, replaceMapStyle } from '../../model/branch-change.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const setMindMap = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'setMindMap',
  role: 'editor',
  says: 'Choose which way a mind map grows from its frame, and whether its lines have elbows, are curved or straight. What you leave out stays as it is',
  input: mapLook,
  stored: replaceMapStyle,
  resolve: laidOut,
  example: { id: 'b_1', layout: 'both', line: 'curved' },
})
