import { Result } from 'effect'
import { readAs } from '../kernel/define/read-as.ts'
import { type Refusal, refuse } from '../kernel/define/refusal.ts'
import { holdCells } from '../model/formula/references.ts'
import { frame } from '../model/frame.ts'
import { headingHeight } from '../model/matrix.ts'
import type { Imported } from './insert.ts'
import { Notes } from './notes.ts'

const mostColumns = 32,
  mostRows = 256,
  mostLetters = 2_000,
  rowHeight = 28

/** The lines that a table holds, and how large all of it is. A cell in quotes may hold separators, line ends and quotes written twice. */
function linesIn(text: string, separator: string) {
  const lines: { readonly cells: readonly string[]; readonly at: number }[] = []
  let line: string[] = [],
    cell = '',
    down = 0,
    all = 0,
    across = 0,
    isQuoted = false
  const endLine = (): void => {
    line.push(cell)
    if (line.some((one) => one.trim() !== '')) {
      down++
      across = Math.max(across, line.length)
      if (lines.length <= mostRows) lines.push({ cells: line, at: all })
    }
    all++
    line = []
    cell = ''
  }
  for (let i = 0; i < text.length; i++) {
    const letter = text[i] ?? ''
    if (isQuoted) {
      if (letter !== '"') cell += letter
      else if (text[i + 1] === '"') cell += text[++i]
      else isQuoted = false
    } else if (letter === '"' && cell === '') isQuoted = true
    else if (letter === separator) {
      line.push(cell)
      cell = ''
    } else if (letter === '\n' || letter === '\r') {
      if (letter === '\r' && text[i + 1] === '\n') i++
      endLine()
    } else cell += letter
  }
  endLine()
  return { lines, down, across }
}
/** Spreadsheets copy cells with tabs. Files have commas, or semicolons where a comma is part of a number. */
function separatorOf(text: string): string {
  const first = (/^.*$/m.exec(text)?.[0] ?? '').replaceAll(/"[^"]*"/g, '')
  const count = (one: string) => first.split(one).length
  return first.includes('\t') ? '\t' : count(';') > count(',') ? ';' : ','
}
/** Whether a text is cells that were copied in a spreadsheet: lines with as many tabs each. A program with tabs is not. */
export function holdsCells(text: string): boolean {
  if (!text.includes('\t')) return false
  const { lines } = linesIn(text, '\t'),
    across = lines[0]?.cells.length ?? 0
  return (
    lines.length > 1 &&
    across > 1 &&
    lines.every(({ cells }) => cells.length === across) &&
    lines.some(({ cells: [first] }) => first?.trim())
  )
}
/** Numbers a computer writes. Anything else stays text, such as 007 or 1,234. */
export const isNumber = (text: string): boolean =>
  /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(text) && text.replaceAll(/\D/g, '').length <= 15

interface How {
  /** Whether what begins with = calculates. Somebody has to ask for it, because the file may come from anybody. */
  readonly formulas?: boolean
}
/** A table from CSV or from cells that were copied in a spreadsheet. The first line gives the headings. */
export function readTable(
  source: string,
  label: string,
  next: () => string,
  { formulas = false }: How = {},
): Imported | Refusal {
  const text = source.replace(/^\ufeff/, ''),
    { lines, down, across } = linesIn(text, separatorOf(text)),
    notes = new Notes()
  const [{ cells: headings } = {}, ...rows] = lines
  if (headings === undefined) return refuse('invalid', 'There are no cells in this')
  if (across > mostColumns)
    notes.add(`Only the first ${mostColumns} of ${across} columns are here, because a table holds no more`)
  if (down - 1 > mostRows)
    notes.add(`Only the first ${mostRows} of ${down - 1} rows are here, because a table holds no more`)
  const id = () => next().replaceAll(/[^a-zA-Z0-9]/g, '')
  const cellOf = (said = '') => {
    const text = said.trim()
    if (text === '') return null
    if (isNumber(text)) return Number(text)
    const isFormula = /^=\s*\S/.test(text)
    if (formulas && isFormula && text.length <= mostLetters)
      return { formula: holdCells(text.toWellFormed(), { columns, rows: fileRows }) }
    if (isFormula) notes.add('Formulas came in as text. Write them into their cells again to have results')
    if (text.length > mostLetters) notes.add(`A cell is cut after ${mostLetters} letters`)
    return text.slice(0, mostLetters).toWellFormed()
  }
  const columns = Array.from({ length: Math.min(across, mostColumns) }, (_, index) => {
    const label = (headings[index] ?? '').trim().slice(0, 256).toWellFormed() || `Column ${index + 1}`
    const longest = rows.reduce((most, row) => Math.max(most, row.cells[index]?.length ?? 0), label.length)
    return { id: `c_${id()}`, label, width: Math.min(300, Math.max(64, Math.round(longest * 6.8) + 20)) }
  })
  const given = (rows.length === 0 ? [{ cells: [], at: 1 }] : rows).map((row) => ({ ...row, id: `r_${id()}` })),
    // In the file the headings are the first row, and lines without anything count as well.
    known = new Map(given.map((row) => [row.at, row.id])),
    fileRows = Array.from({ length: (given.at(-1)?.at ?? 0) + 1 }, (_, at) => ({ id: known.get(at) ?? 'r_none' }))
  const body = given.map((row) => ({
    id: row.id,
    height: rowHeight,
    cells: columns.map((_, index) => cellOf(row.cells[index])),
  }))
  const item: typeof frame.Encoded = {
    id: `b_${id()}`,
    parent: null,
    x: 0,
    y: 0,
    width: columns.reduce((sum, column) => sum + column.width, 0),
    height: headingHeight + rowHeight * body.length,
    label: label.slice(0, 200),
    clip: true,
    locked: false,
    matrix: { columns, rows: body },
  }
  const made = readAs(frame, item)
  return Result.isSuccess(made)
    ? { frames: [made.success], connectors: [], leftOut: notes.all }
    : refuse('invalid', 'These cells do not make a table')
}
