import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { existing, kanbanOf, laid } from '../../model/kanban.ts'
import { rework, reworking } from '../../model/rework.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const moveKanbanColumn = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'moveKanbanColumn',
  role: 'editor',
  says: 'Move a kanban column or a swimlane, with all that is in it, before another one or to the end',
  stored: rework,
  input: record({ id: Schema.String, before: Schema.NullOr(Schema.String) }),
  example: { id: 'b_3', before: 'b_2' },
  resolve: (state, { id, before }) => {
    const item = existing(state, id)
    if (isRefusal(item)) return item
    const kanban = item.kanban === 'column' || item.lane !== undefined ? kanbanOf(state, item.id) : undefined,
      column = kanban?.columns.find((one) => one.frame.id === item.id)
    if (kanban?.board === undefined || column === undefined)
      return refuse('invalid', 'Choose a column of a kanban, or a swimlane')
    const others = kanban.columns.filter((one) => one !== column),
      at = before === null || before === id ? others.length : others.findIndex((one) => one.frame.id === before)
    if (at < 0) return refuse('invalid', 'Choose a column or lane of the same frame to put it before')
    return reworking(state, laid({ ...kanban, columns: others.toSpliced(at, 0, column) }), [item.id])
  },
})
