import { z } from 'zod'
import { lastingId, lastingNumber, lastingText, record } from '../kernel/define/ids.ts'

const column = lastingId('BoardColumn', 'c_')
const row = lastingId('BoardRow', 'r_')
const size = lastingNumber('BoardCellExtent').refine((n) => n > 0 && n <= 1_000_000)
const heading = lastingText('BoardHeading', 256, /\S/).refine((s) => s.isWellFormed())
const text = lastingText('BoardCellText', 2000).refine((s) => s.isWellFormed())
const cell = z.union([text, lastingNumber('BoardCellNumber'), z.null()])
export const inputValue = z.union([z.string(), z.number(), z.null()])
export const plotKind = z.enum(['column', 'bar', 'line'])
const plot = record({ kind: plotKind, labels: column, values: column })
const columns = z
  .array(record({ id: column, label: heading, width: size }))
  .min(1)
  .max(32)
  .readonly()
const rows = z
  .array(record({ id: row, height: size, cells: z.array(cell).min(1).max(32).readonly() }))
  .min(1)
  .max(256)
  .readonly()

export const matrix = record({ columns, rows, plot: plot.optional() }).refine((data) => {
  if (
    new Set(data.columns.map((c) => c.id)).size !== data.columns.length ||
    new Set(data.rows.map((r) => r.id)).size !== data.rows.length ||
    data.rows.some((r) => r.cells.length !== data.columns.length)
  )
    return false
  const plot = data.plot
  if (plot === undefined) return true
  const labels = data.columns.findIndex((c) => c.id === plot.labels),
    values = data.columns.findIndex((c) => c.id === plot.values)
  return (
    labels >= 0 &&
    values >= 0 &&
    labels !== values &&
    data.rows.every(
      (row) =>
        typeof row.cells[labels] === 'string' && (typeof row.cells[values] === 'number' || row.cells[values] === null),
    ) &&
    data.rows.some((row) => typeof row.cells[values] === 'number')
  )
})
export type Matrix = z.output<typeof matrix>
