import { Result, Schema } from 'effect'
import { record } from '../kernel/define/ids.ts'
import { readAs } from '../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../kernel/define/refusal.ts'
import { hiddenRows } from '../model/filter.ts'
import { shownTable } from '../model/formula/results.ts'
import { ancestry, type BoardReader, origin } from '../model/frame.ts'
import { headingOf } from '../model/matrix.ts'
import { objectId } from '../model/spatial-index.ts'

const corner = record({ row: Schema.String, column: Schema.String })
const missing = () => refuse('deleted', 'Choose an existing board table and both corners')
const invalid = () => refuse('invalid', 'Choose a representable table region and cell range')

function locate(state: BoardReader | undefined, id: string) {
  const key = readAs(objectId, id)
  if (state === undefined || Result.isFailure(key)) return missing()
  const chain = ancestry(state, key.success)
  if (isRefusal(chain)) return chain
  if (chain.some((frame) => frame.hidden)) return refuse('not_allowed', 'Choose a visible table')
  const frame = chain.at(-1)
  if (frame?.matrix === undefined) return missing()
  return { frame, table: frame.matrix, world: { ...origin(chain), width: frame.width, height: frame.height } }
}

export function range(
  state: BoardReader | undefined,
  id: string,
  first: typeof corner.Encoded,
  last: typeof corner.Encoded,
) {
  const result = locate(state, id)
  if (isRefusal(result)) return result
  const start = readAs(corner, first),
    end = readAs(corner, last)
  if (Result.isFailure(start) || Result.isFailure(end)) return invalid()
  const { table, world } = result,
    shown = shownTable(table),
    hidden = hiddenRows(table)
  const left = table.columns.findIndex((c) => c.id === start.success.column),
    right = table.columns.findIndex((c) => c.id === end.success.column)
  const top = table.rows.findIndex((r) => r.id === start.success.row),
    bottom = table.rows.findIndex((r) => r.id === end.success.row)
  if (Math.min(left, right, top, bottom) < 0) return missing()
  if (top > bottom || left > right) return invalid()
  const selected: { readonly x: number; readonly width: number; readonly column: string; readonly index: number }[] = []
  let x = world.x,
    y = world.y + headingOf(table)
  for (const [index, column] of table.columns.entries()) {
    if (x + column.width <= x) return invalid()
    if (index >= left && index <= right) selected.push({ x, width: column.width, column: column.id, index })
    x += column.width
  }
  const rows = []
  for (const [index, row] of shown.rows.entries()) {
    if (hidden.has(row.id)) continue
    if (y + row.height <= y) return invalid()
    if (index >= top && index <= bottom)
      rows.push(
        selected.map((cell) => ({
          row: row.id,
          column: cell.column,
          value: row.cells[cell.index] ?? null,
          x: cell.x,
          y,
          width: cell.width,
          height: row.height,
        })),
      )
    y += row.height
  }
  return rows
}
