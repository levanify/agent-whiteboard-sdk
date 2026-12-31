import { Result } from 'effect'
import { readAs } from '../../kernel/define/read-as.ts'
import { workOut } from '../../model/formula/functions.ts'
import { type Cell as At, parse } from '../../model/formula/parse.ts'
import { type Piece, piecesOf } from '../../model/formula/pieces.ts'
import { shownTable } from '../../model/formula/results.ts'
import { Fault, type Known, type Raw, textOf } from '../../model/formula/value.ts'
import { type Matrix, type MatrixInput, matrix } from '../../model/matrix.ts'
import { isCovered } from '../../model/merges.ts'
import type { Notes } from '../notes.ts'
import type { Clock } from './unreadable.ts'

/** A formula as the file has it, with the cells named as on its sheet. */
export interface SheetFormula {
  /** Its place in the table, from 0. */
  readonly row: number
  readonly column: number
  readonly text: string
  /** What the file says that it gives, or nothing if nobody has worked it out. */
  readonly result: Raw | undefined
  /** Whether that is a day, a time or a fault, which a formula of a board does not give. */
  readonly isOther: boolean
}
/** Where the rows or the columns of a sheet are in the table. */
export interface Along {
  /** By the number on the sheet, from 1. */
  readonly at: ReadonlyMap<number, number>
  /** Whether something from here to there may have been left behind. */
  readonly isLost: (from: number, to: number) => boolean
}
const named = /^(\$?)([A-Z]{1,3})(\$?)(\d+)$/i
const columnOf = (letters: string): number =>
  [...letters.toUpperCase()].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0)
const cellIn = (text: string) => {
  const [, fixed = '', letters = '', still = '', digits = ''] = named.exec(text) ?? []
  return { fixed, still, column: columnOf(letters), row: Number(digits) }
}

/** The first and the last of these that are in the table. Nothing if one that is not may hold something. */
function within({ at, isLost }: Along, a: number, b: number): readonly [number, number] | undefined {
  const [from, to] = [Math.min(a, b), Math.max(a, b)]
  if (isLost(from, to)) return undefined
  let first = Infinity,
    last = -1
  for (const [number, place] of at)
    if (number >= from && number <= to) {
      first = Math.min(first, place)
      last = Math.max(last, place)
    }
  return last < 0 ? undefined : a <= b ? [first, last] : [last, first]
}
/**
 * The formula with the cells of the table in place of those of the sheet, or nothing if it needs one that is not there.
 * A range may take in the headings. They are words, so whether that matters shows when it is worked out.
 */
export function moved(text: string, rows: Along, columns: Along): string | undefined {
  const pieces: Piece[] = piecesOf(text.replaceAll(/_xlfn\./gi, '')).filter(({ kind }) => kind !== 'space'),
    held = (fixed: string, column: number, still: string, row: number) =>
      `{${fixed}c_${column + 1} ${still}r_${row + 1}}`
  let said = '='
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i]
    if (piece === undefined || piece.kind === 'other' || piece.kind === 'gone' || piece.kind === 'held')
      return undefined
    if (piece.kind !== 'cell') {
      said += piece.text
      continue
    }
    const from = cellIn(piece.text)
    if (pieces[i + 1]?.text !== ':') {
      const [column, row] = [columns.at.get(from.column), rows.at.get(from.row)]
      if (column === undefined || row === undefined) return undefined
      said += held(from.fixed, column, from.still, row)
      continue
    }
    const last = pieces[i + 2]
    if (last?.kind !== 'cell') return undefined
    const to = cellIn(last.text),
      across = within(columns, from.column, to.column),
      down = within(rows, from.row, to.row)
    if (across === undefined || down === undefined) return undefined
    said += `${held(from.fixed, across[0], from.still, down[0])}:${held(to.fixed, across[1], to.still, down[1])}`
    i += 2
  }
  return said
}

/** Programs work out the last digits in different ways. */
const isSame = (made: Known, wanted: Raw): boolean =>
  made instanceof Fault
    ? false
    : typeof made === 'number' && typeof wanted === 'number'
      ? Math.abs(made - wanted) <= 1e-12 * Math.max(1, Math.abs(made), Math.abs(wanted))
      : typeof made !== 'number' && typeof wanted !== 'number' && textOf(made) === textOf(wanted)
/** How many cells are read to try the formulas of one sheet. */
const mostRead = 2_000_000
const placeOf = (id: string): number => Number(id.slice(2)) - 1
const usualResult = 'A formula became its last result',
  noResult = 'A formula that was never worked out is an empty cell. Open the file in its own program and save it',
  newResult = 'A formula that was never worked out in its own program is worked out here'

/**
 * The table with each formula that a board works out to the same result. The others stay as what the file says they
 * give. Each is tried with the results that the file has for all the others, so one that cannot be kept takes no other
 * along.
 */
export function withFormulas(
  table: MatrixInput,
  formulas: readonly SheetFormula[],
  rows: Along,
  columns: Along,
  notes: Notes,
  clock: Clock,
): MatrixInput {
  const cells = table.rows.map((row) => [...row.cells]),
    results = new Map(formulas.map((one) => [`${one.row} ${one.column}`, one.result]))
  let left = mostRead
  const read = (row: number, column: number): Raw => {
    const result = results.get(`${row} ${column}`)
    if (typeof result === 'boolean') return result
    const cell = cells[row]?.[column] ?? null
    return typeof cell === 'object' ? null : cell
  }
  const sheet = {
    cell: ({ row, column }: At): Known => read(placeOf(row), placeOf(column)),
    range: (from: At, to: At): readonly Raw[] | Fault => {
      const [top, bottom] = [placeOf(from.row), placeOf(to.row)].toSorted((a, b) => a - b),
        [first, last] = [placeOf(from.column), placeOf(to.column)].toSorted((a, b) => a - b),
        all: Raw[] = []
      if (top === undefined || bottom === undefined || first === undefined || last === undefined) return all
      left -= (bottom - top + 1) * (last - first + 1)
      if (left < 0) return new Fault('Too much to work out')
      for (let row = top; row <= bottom; row++)
        for (let column = first; column <= last; column++) all.push(read(row, column))
      return all
    },
  }
  const kept = new Map<string, SheetFormula & { readonly formula: string }>()
  for (const [index, one] of formulas.entries()) {
    if (index % 100 === 0) clock.check()
    const formula = one.isOther || isCovered(table, one.row, one.column) ? undefined : moved(one.text, rows, columns)
    if (formula === undefined) continue
    if (one.result === undefined || isSame(workOut(parse(formula), sheet), one.result))
      kept.set(`${one.row} ${one.column}`, { ...one, formula })
  }
  // Then all of them together, where merged cells count as one and a formula may turn out to need itself.
  for (let round = 0; ; round++) {
    const made = {
        ...table,
        rows: table.rows.map((row, down) => ({
          ...row,
          cells: (cells[down] ?? []).map((cell, across) => {
            const formula = kept.get(`${down} ${across}`)?.formula
            return formula === undefined ? cell : { formula }
          }),
        })),
      },
      read = readAs(matrix, made),
      wrong =
        kept.size === 0 ? [] : Result.isSuccess(read) && round < 8 ? wrongIn(read.success, kept) : [...kept.keys()]
    if (wrong.length === 0) {
      for (const { row, column, result } of formulas) {
        const isKept = kept.has(`${row} ${column}`)
        if (!isKept) notes.add(result === undefined ? noResult : usualResult)
        else if (result === undefined) notes.add(newResult)
      }
      return made
    }
    for (const key of wrong) kept.delete(key)
  }
}
function wrongIn(table: Matrix, kept: ReadonlyMap<string, SheetFormula>): readonly string[] {
  const { rows, faults } = shownTable(table)
  return [...kept].flatMap(([key, { row, column, result }]) => {
    const isFault = faults.has(`${table.rows[row]?.id}/${table.columns[column]?.id}`),
      isRight = !isFault && (result === undefined || isSame(rows[row]?.cells[column] ?? null, result))
    return isRight ? [] : [key]
  })
}
