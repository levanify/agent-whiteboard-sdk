import { Result } from 'effect'
import { readAs } from '../kernel/define/read-as.ts'
import type { BoardReader, Frame, FrameId } from './frame.ts'
import { frame } from './frame.ts'
import type { Matrix } from './matrix.ts'

const columnsOf = (table: Matrix | undefined): string | undefined =>
  table && JSON.stringify(table.columns.map(({ id }) => id))

/**
 * A copied frame as it is under new IDs. A chart follows the copy of its table. If the table was not copied, it
 * follows the same table as before, or, on a board without that table, takes the numbers with it and becomes a chart
 * of its own.
 */
export function copiedContent(
  item: Frame,
  copyOf: (id: FrameId) => FrameId | undefined,
  numbers?: Matrix,
  to?: Pick<BoardReader, 'frames'>,
): Frame {
  if (item.chart === undefined) return item
  const { chart, ...rest } = item,
    table = copyOf(chart.table),
    there = columnsOf(to?.frames.get(chart.table)?.matrix)
  if (table !== undefined) return { ...item, chart: { ...chart, table } }
  // Somebody can give frames on two boards the same ID.
  if (numbers === undefined || columnsOf(numbers) === there) return item
  const own = readAs(frame, { ...rest, matrix: { ...numbers, plot: chart.plot } })
  return Result.isSuccess(own) ? own.success : item
}
