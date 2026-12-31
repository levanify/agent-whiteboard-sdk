import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { existing, kanbanOf, laid } from '../../model/kanban.ts'
import { rework, reworking } from '../../model/rework.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const tidyKanban = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'tidyKanban',
  role: 'editor',
  says: 'Close the gaps in a kanban, or between swimlanes, after frames in it were deleted or resized',
  stored: rework,
  input: record({ id: Schema.String }),
  example: { id: 'b_1' },
  resolve: (state, { id }) => {
    const item = existing(state, id)
    if (isRefusal(item)) return item
    const kanban = kanbanOf(state, item.id)
    if (kanban === undefined) return refuse('invalid', 'Choose a kanban, one of its columns, or a swimlane')
    return reworking(state, laid(kanban), [])
  },
})
