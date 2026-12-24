export type Cell = string | number | null

/** "12", "-3.5", "1e3" and "1,234,567" are numbers. "007", "1,5" and long codes stay text. */
export function cellOf(text: string): Cell {
  const words = text.trim()
  if (words === '') return null
  const digits = /^-?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/.test(words) ? words.replaceAll(',', '') : words
  return /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(digits) &&
    digits.replaceAll(/\D/g, '').length <= 15 &&
    Number.isFinite(Number(digits))
    ? Number(digits)
    : text
}

/** The rows and cells that a spreadsheet puts on the clipboard. Cells with line breaks are in quotes. */
export function pastedCells(text: string): readonly (readonly Cell[])[] {
  const rows: string[][] = [[]]
  const cells = /(?:"((?:[^"]|"")*)"(?=[\t\r\n]|$)|([^\t\r\n]*))(\t|\r\n|\r|\n|$)/gy
  for (;;) {
    const found = cells.exec(text)
    if (found === null) break
    rows.at(-1)?.push(found[1]?.replaceAll('""', '"') ?? found[2] ?? '')
    if (found[3] === '') break
    if (found[3] !== '\t') rows.push([])
  }
  // A spreadsheet ends the last row too, and that is not one more empty row.
  if (rows.length > 1 && rows.at(-1)?.join('') === '') rows.pop()
  return rows.map((row) => row.map(cellOf))
}
export const copiedCells = (rows: readonly (readonly Cell[])[]): string =>
  rows
    .map((row) =>
      row
        .map((cell) => {
          const text = cell === null ? '' : String(cell)
          return /[\t\r\n]|^"/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
        })
        .join('\t'),
    )
    .join('\n')
