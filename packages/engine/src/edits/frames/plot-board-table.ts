import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { isRefusal } from '../../kernel/define/refusal.ts'
import { tableSize } from '../../model/filter.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceTable, tableChange } from '../../model/frame-change.ts'
import { plotKind } from '../../model/matrix.ts'
import { pickPlot, plotInput } from '../../model/pick-plot.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const plotBoardTable = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'plotBoardTable',
  role: 'editor',
  says: 'Turn a frame with a table into a chart of its numbers. The table stays behind it: kind table shows it again. To keep the table in sight and have a chart beside it use addChart',
  stored: replaceTable,
  input: record({
    id: Schema.String.annotate({ description: 'The frame that holds the table' }),
    kind: Schema.Union([plotKind, Schema.Literal('table')]).annotate({
      description: 'table shows the table again and needs nothing else',
    }),
    ...plotInput,
  }),
  example: { id: 'b_1', kind: 'column', labels: 'c_1', values: 'c_2' },
  resolve: (state, { id, kind, ...given }) =>
    tableChange(
      state,
      id,
      (table) => {
        if (table === undefined) return undefined
        const { plot: _plot, ...rest } = table
        if (kind === 'table') return rest
        const plot = pickPlot(table, { kind, ...given })
        return isRefusal(plot) ? plot : { ...rest, plot }
      },
      {
        size: (frame, table) =>
          kind === 'table'
            ? tableSize(table)
            : { width: Math.max(frame.width, 360), height: Math.max(frame.height, 240) },
      },
    ),
})
