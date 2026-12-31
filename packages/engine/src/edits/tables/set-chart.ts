import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceChart, replaceTable } from '../../model/frame-change.ts'
import { existing } from '../../model/kanban.ts'
import { changedPlot, plotChange } from '../../model/pick-plot.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const setChart = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'setChart',
  role: 'editor',
  says: 'Change parts of a chart, such as its kind, columns, titles or number format, and leave the rest. null puts back what it does by itself',
  stored: Schema.Union([replaceChart, replaceTable]),
  input: record({ id: Schema.String, ...plotChange }),
  example: { id: 'b_2', kind: 'area', yTitle: 'Orders per week', format: null },
  resolve: (state, { id, ...given }) => {
    const item = existing(state, id)
    if (isRefusal(item)) return item
    const now = item.chart?.plot ?? item.matrix?.plot,
      table = item.chart === undefined ? item.matrix : state.frames.get(item.chart.table)?.matrix
    if (now === undefined) return refuse('invalid', 'Choose a frame that shows a chart')
    if (table === undefined) return refuse('deleted', 'The table of this chart is gone')
    const plot = changedPlot(table, now, given)
    if (isRefusal(plot)) return plot
    return item.chart === undefined
      ? { kind: 'matrix' as const, id: item.id, before: table, after: { ...table, plot } }
      : { kind: 'chart' as const, id: item.id, before: item.chart, after: { ...item.chart, plot } }
  },
})
