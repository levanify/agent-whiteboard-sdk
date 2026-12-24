import type { z } from 'zod'
import type { inputValue } from '../matrix.ts'
import { type Grid, holdCells, nameCells } from './references.ts'

export interface Formula {
  readonly formula: string
}
type Typed = string | number | null
/** Written with a quote before it, "=" begins ordinary text, as in a spreadsheet. */
const isFormula = (text: string): boolean => /^=\s*\S/.test(text),
  isQuoted = (text: string): boolean => /^'+=\s*\S/.test(text)

/** What somebody wrote, as a cell. A formula still names its cells by letter and number. */
export function written(value: z.output<typeof inputValue>): Typed | Formula {
  if (typeof value === 'object' && value !== null)
    return { formula: value.formula.startsWith('=') ? value.formula : `=${value.formula}` }
  if (typeof value !== 'string') return value
  return isFormula(value) ? { formula: value } : isQuoted(value) ? value.slice(1) : value
}
/** What somebody would have to write to get this cell. */
export function typed<Value extends string | number>(cell: Value | null | Formula, grid: Grid): string | Value | null {
  if (cell === null || typeof cell === 'number') return cell
  if (typeof cell === 'object') return nameCells(cell.formula, grid)
  return typeof cell === 'string' && (isFormula(cell) || isQuoted(cell)) ? `'${cell}` : cell
}
/** The rows with the cells in their formulas by ID. */
export const heldRows = <Row extends { readonly cells: readonly unknown[]; readonly id: string }>(
  rows: readonly Row[],
  columns: Grid['columns'],
): readonly Row[] =>
  rows.map((row) =>
    row.cells.some((cell) => typeof cell === 'object' && cell !== null)
      ? {
          ...row,
          cells: row.cells.map((cell) =>
            typeof cell === 'object' && cell !== null && 'formula' in cell
              ? { formula: holdCells(String(cell.formula), { columns, rows }) }
              : cell,
          ),
        }
      : row,
  )
