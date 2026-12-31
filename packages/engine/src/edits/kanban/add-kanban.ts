import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { isUpTo } from '../../kernel/define/formats.ts'
import { record } from '../../kernel/define/ids.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { trimmed } from '../../kernel/define/rewriting.ts'
import { type Board, type BoardReader, frame } from '../../model/frame.ts'
import { freshId, kanbanGrid, laid } from '../../model/kanban.ts'
import { ownId } from '../../model/own-id.ts'
import { rework, reworking } from '../../model/rework.ts'
import { usualLook } from '../../model/theme-look.ts'
import { frameChange } from '../undo/restore-frame.ts'

const title = trimmed.check(Schema.isMinCodePoints(1), isUpTo(200))
export const addKanban = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'addKanban',
  role: 'editor',
  says: 'Add a kanban with columns for task cards. To fill it with addCard in the same batch, give its columns IDs of your own',
  stored: rework,
  input: record({
    id: ownId,
    x: Schema.Finite,
    y: Schema.Finite,
    title: Schema.String.check(isUpTo(200)),
    columns: Schema.optional(
      Schema.Array(Schema.Union([title, record({ id: ownId, title })]))
        .check(Schema.isMinLength(1), Schema.isMaxLength(50))
        .annotate({ readOnly: true })
        .annotate({ description: 'From left to right. Without it: To do, Doing and Done' }),
    ),
  }),
  example: { x: 0, y: 0, title: 'Launch', columns: ['To do', { id: 'b_doing', title: 'Doing' }, 'Done'] },
  resolve: (state, { id, x, y, title, columns = ['To do', 'Doing', 'Done'] }, context) => {
    const fresh = () => freshId(context.ids.next)
    const common = { parent: null, x, y, width: kanbanGrid.width, height: kanbanGrid.least, clip: false, locked: false }
    const board = readAs(frame, {
      ...common,
      id: id ?? fresh(),
      label: title,
      kanban: 'board',
      style: usualLook('kanban', state.theme),
    })
    const made = columns.map((one) => {
      const { id, title } = typeof one === 'string' ? { id: undefined, title: one } : one
      return readAs(frame, {
        ...common,
        id: id ?? fresh(),
        label: title,
        kanban: 'column',
        style: usualLook('column', state.theme),
      })
    })
    if (Result.isFailure(board) || made.some((one) => Result.isFailure(one)))
      return refuse('invalid', 'Supply finite board positions')
    const kanban = {
      board: board.success,
      columns: made.flatMap((one) => (Result.isSuccess(one) ? [{ frame: one.success, cards: [] }] : [])),
    }
    return reworking(state, laid(kanban))
  },
})
