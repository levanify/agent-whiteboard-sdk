import type { Matrix } from '../matrix.ts'
import { type Formula, heldRows, written } from './formulas.ts'
import { shownTable, type Value } from './results.ts'

/** What a cell would show with this in it. For words and numbers there is nothing to tell. */
export function triedFormula(
  table: Matrix,
  { row, column }: { readonly row: string; readonly column: string },
  text: string,
): { readonly value: Value } | { readonly fault: string } | undefined {
  const cell = written(text),
    at = table.columns.findIndex(({ id }) => id === column)
  if (typeof cell !== 'object' || cell === null || at < 0) return undefined
  const rows = table.rows.map((one) =>
      one.id === row ? { ...one, cells: (one.cells as readonly unknown[]).with(at, cell as Formula) } : one,
    ),
    shown = shownTable({ ...table, rows: heldRows(rows, table.columns) as Matrix['rows'] }),
    fault = shown.faults.get(`${row}/${column}`)
  return fault === undefined ? { value: shown.rows.find(({ id }) => id === row)?.cells[at] ?? null } : { fault }
}
