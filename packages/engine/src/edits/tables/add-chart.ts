import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { type Board, type BoardReader, frame } from '../../model/frame.ts'
import { create } from '../../model/frame-change.ts'
import { existing, freshId, inWorld } from '../../model/kanban.ts'
import { plotKind, seriesOf } from '../../model/matrix.ts'
import { ownId } from '../../model/own-id.ts'
import { pickPlot, plotInput } from '../../model/pick-plot.ts'
import { usualLook } from '../../model/theme-look.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const addChart = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'addChart',
  role: 'editor',
  says: 'Add a chart that follows a table: when a cell changes, the chart does too. Columns go by their IDs, which read_board shows. It draws every row, also one with totals, so keep totals out of its columns',
  stored: create.refine(({ item }) => item.chart !== undefined, 'Name the table of the chart'),
  input: record({
    id: ownId,
    table: z.string().describe('The frame that holds the table'),
    kind: plotKind,
    ...plotInput,
    x: z.number().optional().describe('Without x and y: to the right of the table'),
    y: z.number().optional(),
    width: z.number().positive().optional(),
    height: z.number().positive().optional(),
  }),
  example: { table: 'b_1', kind: 'line', labels: 'c_1', values: ['c_2', 'c_3'] },
  resolve: (state, { id, table: key, x, y, width = 480, height = 300, ...given }, context) => {
    const source = existing(state, key)
    if (isRefusal(source)) return source
    const table = source.matrix
    if (table === undefined) return refuse('invalid', 'Choose a frame with a table')
    const plot = pickPlot(table, given)
    if (isRefusal(plot)) return plot
    const at = inWorld(state, source)
    if (isRefusal(at)) return at
    const name = (id: string) => table.columns.find((column) => column.id === id)?.label ?? ''
    const item = frame.safeParse({
      id: id ?? freshId(context.ids.next),
      parent: null,
      x: x ?? at.x + source.width + 40,
      y: y ?? at.y,
      width,
      height,
      label: `${seriesOf(plot).map(name).join(', ')} by ${name(plot.labels)}`,
      clip: true,
      locked: false,
      chart: { table: source.id, plot },
      ...(state.theme === undefined ? {} : { style: usualLook('rect', state.theme) }),
    })
    if (item.success && state.frames.has(item.data.id))
      return refuse('invalid', 'Use an ID that is not on the board yet')
    return item.success
      ? create.parse({ kind: 'create', item: item.data })
      : refuse('invalid', 'Supply finite board bounds')
  },
})
