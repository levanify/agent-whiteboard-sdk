import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { type Board, type BoardReader, frame } from '../../model/frame.ts'
import { freshId, kanbanGrid, laid } from '../../model/kanban.ts'
import { ownId } from '../../model/own-id.ts'
import { rework, reworking } from '../../model/rework.ts'
import { usualLook } from '../../model/theme-look.ts'
import { frameChange } from '../undo/restore-frame.ts'

const title = z.string().trim().min(1).max(200)
export const addKanban = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'addKanban',
  role: 'editor',
  says: 'Add a kanban with columns for task cards. To fill it with addCard in the same batch, give its columns IDs of your own',
  stored: rework,
  input: record({
    id: ownId,
    x: z.number(),
    y: z.number(),
    title: z.string().max(200),
    columns: z
      .array(z.union([title, record({ id: ownId, title })]))
      .min(1)
      .max(50)
      .readonly()
      .optional()
      .describe('From left to right. Without it: To do, Doing and Done'),
  }),
  example: { x: 0, y: 0, title: 'Launch', columns: ['To do', { id: 'b_doing', title: 'Doing' }, 'Done'] },
  resolve: (state, { id, x, y, title, columns = ['To do', 'Doing', 'Done'] }, context) => {
    const fresh = () => freshId(context.ids.next)
    const common = { parent: null, x, y, width: kanbanGrid.width, height: kanbanGrid.least, clip: false, locked: false }
    const board = frame.safeParse({
      ...common,
      id: id ?? fresh(),
      label: title,
      kanban: 'board',
      style: usualLook('kanban', state.theme),
    })
    const made = columns.map((one) => {
      const { id, title } = typeof one === 'string' ? { id: undefined, title: one } : one
      return frame.safeParse({
        ...common,
        id: id ?? fresh(),
        label: title,
        kanban: 'column',
        style: usualLook('column', state.theme),
      })
    })
    if (!board.success || made.some((one) => !one.success)) return refuse('invalid', 'Supply finite board positions')
    const kanban = {
      board: board.data,
      columns: made.flatMap(({ data }) => (data ? [{ frame: data, cards: [] }] : [])),
    }
    return reworking(state, laid(kanban))
  },
})
