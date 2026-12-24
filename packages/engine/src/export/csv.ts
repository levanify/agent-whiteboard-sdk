import { shownTable } from '../model/formula/results.ts'
import type { Matrix } from '../model/matrix.ts'

function cellOf(value: string | number | null): string {
  const words = value === null ? '' : String(value),
    // A spreadsheet would work out words that begin like this, whoever wrote them. An amount or a phone number is safe.
    text = typeof value === 'string' && /^\s*(?:[=@]|[-+](?![\d\s.,()%-]*$))/.test(words) ? `'${words}` : words
  return /[",\r\n]|^\s|\s$/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}
/** Lines of cells as a file for a spreadsheet. */
export const csvOf = (lines: readonly (readonly (string | number | null)[])[]): string =>
  `${lines.map((line) => line.map(cellOf).join(',')).join('\r\n')}\r\n`

/** The table as a file for a spreadsheet, with results in place of formulas. */
export function tableCsv(table: Matrix): string {
  const { columns, rows, heading } = shownTable(table)
  return csvOf([...(heading === false ? [] : [columns.map(({ label }) => label)]), ...rows.map(({ cells }) => cells)])
}
