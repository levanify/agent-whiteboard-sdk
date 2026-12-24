import { type Piece, piecesOf } from './pieces.ts'

interface Named {
  readonly id: string
}
export interface Grid {
  readonly columns: readonly Named[]
  readonly rows: readonly Named[]
}
/** 0 is A, 26 is AA. */
export function columnLetters(index: number): string {
  let letters = ''
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26))
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters
  return letters
}
const columnIndex = (letters: string): number =>
  [...letters.toUpperCase()].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1
/** B2 is the second cell of the second row below the column names. */
export const cellName = (column: number, row: number): string => `${columnLetters(column)}${row + 1}`

const joined = (pieces: readonly Piece[]): string => pieces.map(({ text }) => text).join('')
const eachOf = (text: string, kind: Piece['kind'], change: (text: string) => string): string =>
  joined(piecesOf(text).map((piece) => (piece.kind === kind ? { ...piece, text: change(piece.text) } : piece)))

const named = /^(\$?)([A-Za-z]+)(\$?)([0-9]+)$/
const heldAt = /^\{(\$?)(c_[0-9A-Za-z]+) (\$?)(r_[0-9A-Za-z]+)\}$/
export function heldCell(text: string) {
  const [, , column = '', , row = ''] = heldAt.exec(text) ?? []
  return { column, row }
}
/** With cells by their IDs, so that it still means the same cells after others are added, moved or sorted. */
export const holdCells = (formula: string, { columns, rows }: Grid): string =>
  eachOf(formula, 'cell', (text) => {
    const [, fixed = '', letters = '', still = '', number = ''] = named.exec(text) ?? [],
      column = columns[columnIndex(letters)]?.id,
      row = rows[Number(number) - 1]?.id
    return column === undefined || row === undefined ? text.toUpperCase() : `{${fixed}${column} ${still}${row}}`
  })
/** As a person writes it. A cell that was deleted is #REF!, as in a spreadsheet. */
export function nameCells(formula: string, { columns, rows }: Grid): string {
  const [columnAt, rowAt] = [columns, rows].map((list) => new Map(list.map(({ id }, at) => [id, at])))
  return eachOf(formula, 'held', (text) => {
    const [, fixed = '', column = '', still = '', row = ''] = heldAt.exec(text) ?? [],
      [across, down] = [columnAt?.get(column), rowAt?.get(row)]
    return across === undefined || down === undefined ? '#REF!' : `${fixed}${columnLetters(across)}${still}${down + 1}`
  })
}
/** The same formula some cells further, as copying one does. What has a $ stays. */
export const shiftCells = (formula: string, right: number, down: number): string =>
  eachOf(formula, 'cell', (text) => {
    const [, fixed = '', letters = '', still = '', number = ''] = named.exec(text) ?? [],
      column = columnIndex(letters) + (fixed === '' ? right : 0),
      row = Number(number) - 1 + (still === '' ? down : 0)
    return column < 0 || row < 0 ? '#REF!' : `${fixed}${columnLetters(column)}${still}${row + 1}`
  })

type Ends = (first: string, last: string) => readonly [string, string]
interface Changes {
  /** The new corners of a range, which is two cells with a colon between them. */
  readonly columns?: Ends
  readonly rows?: Ends
  /** Another cell for one that is named by itself. */
  readonly cell?: (at: { readonly column: string; readonly row: string }) => {
    readonly column: string
    readonly row: string
  }
}
const same: Ends = (first, last) => [first, last]
/** Gives a formula other cells. */
export function changeCells(formula: string, { columns = same, rows = same, cell }: Changes): string {
  const pieces = [...piecesOf(formula)]
  const next = (from: number) => {
    const at = pieces.findIndex(({ kind }, index) => index > from && kind !== 'space')
    return at < 0 ? pieces.length : at
  }
  for (let at = 0; at < pieces.length; at++) {
    const colon = next(at),
      to = next(colon),
      [first, last] = [pieces[at], pieces[to]]
    if (first?.kind !== 'held') continue
    if (pieces[colon]?.text !== ':' || last?.kind !== 'held') {
      const [, fixed = '', , still = ''] = heldAt.exec(first.text) ?? [],
        next = cell?.(heldCell(first.text))
      if (next !== undefined) pieces[at] = { ...first, text: `{${fixed}${next.column} ${still}${next.row}}` }
      continue
    }
    const [, a = '', firstColumn = '', b = '', firstRow = ''] = heldAt.exec(first.text) ?? [],
      [, c = '', lastColumn = '', d = '', lastRow = ''] = heldAt.exec(last.text) ?? []
    const [left, right] = columns(firstColumn, lastColumn),
      [top, bottom] = rows(firstRow, lastRow)
    pieces[at] = { ...first, text: `{${a}${left} ${b}${top}}` }
    pieces[to] = { ...last, text: `{${c}${right} ${d}${bottom}}` }
    at = to
  }
  return joined(pieces)
}
