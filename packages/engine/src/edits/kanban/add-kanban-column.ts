import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { isUpTo } from '../../kernel/define/formats.ts'
import { record } from '../../kernel/define/ids.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { trimmed } from '../../kernel/define/rewriting.ts'
import { type Board, type BoardReader, frame } from '../../model/frame.ts'
import { existing, freshId, kanbanGrid, kanbanOf, laid } from '../../model/kanban.ts'
import { ownId } from '../../model/own-id.ts'
import { rework, reworking } from '../../model/rework.ts'
import { laneSizes } from '../../model/swimlanes.ts'
import { usualLook } from '../../model/theme-look.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const addKanbanColumn = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'addKanbanColumn',
  role: 'editor',
  says: 'Add a column to a kanban, or a lane to swimlanes, before another one or at the end',
  stored: rework,
  input: record({
    kanban: Schema.String.annotate({ description: 'The ID of the kanban, or of the frame around the swimlanes' }),
    id: ownId,
    title: trimmed.check(Schema.isMinCodePoints(1), isUpTo(200)),
    before: Schema.optional(Schema.NullOr(Schema.String)),
  }),
  example: { kanban: 'b_1', title: 'Blocked', before: 'b_4' },
  resolve: (state, { kanban: key, id, title, before = null }, context) => {
    const board = existing(state, key)
    if (isRefusal(board)) return board
    const kanban = kanbanOf(state, board.id)
    if (kanban === undefined || kanban.board !== board)
      return refuse('invalid', 'Choose a kanban or the frame around swimlanes, not a column, a lane or a card')
    const { way } = kanban,
      last = kanban.columns.at(-1)?.frame
    const column = mustBe(frame, {
      id: id ?? freshId(context.ids.next),
      parent: board.id,
      x: 0,
      y: kanbanGrid.title,
      ...(way === undefined || last === undefined
        ? { width: kanbanGrid.width, height: kanbanGrid.least }
        : { ...laneSizes[way], ...(way === 'across' ? { width: last.width } : { height: last.height }) }),
      label: title,
      clip: false,
      locked: false,
      ...(way === undefined ? { kanban: 'column' } : { lane: way }),
      style: usualLook(way === undefined ? 'column' : 'lane', state.theme),
    })
    if (state.frames.has(column.id)) return refuse('invalid', 'Use an ID that is not on the board yet')
    const at = before === null ? kanban.columns.length : kanban.columns.findIndex((one) => one.frame.id === before)
    if (at < 0) return refuse('invalid', 'Choose a column or lane of the same frame to put it before')
    return reworking(
      state,
      laid({ ...kanban, columns: kanban.columns.toSpliced(at, 0, { frame: column, cards: [] }) }),
      [column.id],
    )
  },
})
