import { changeCells } from './formula/references.ts'
import type { Matrix } from './matrix.ts'

type Rows = Matrix['rows']
/** Whether a formula of this row takes in several other rows, and not its own as a sum so far does. */
function addsUp(rows: Rows, at: number): boolean {
  let found = false
  for (const cell of rows[at]?.cells ?? [])
    if (typeof cell === 'object' && cell !== null)
      changeCells(cell.formula, {
        rows: (...ends) => {
          const [low = 0, high = 0] = ends
            .map((id) => rows.findIndex((row) => row.id === id))
            .toSorted((one, other) => one - other)
          if (low >= 0 && high > low && (at < low || at > high)) found = true
          return ends
        },
      })
  return found
}
/** The last row above the totals, which stay at the bottom and in sight. Sorted, they would add up themselves. */
export function lastBeforeTotals(rows: Rows, first: number, last: number): number {
  let end = last
  for (let at = last; at > first; at--) {
    if (addsUp(rows, at)) end = at - 1
    else if (rows[at]?.cells.some((cell) => cell !== null && cell !== '')) break
  }
  return end
}
