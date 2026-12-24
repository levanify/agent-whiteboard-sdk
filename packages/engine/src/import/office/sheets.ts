import { widthOf } from '../../layout/measure.ts'
import { shiftCells } from '../../model/formula/references.ts'
import { mostColumns, mostRows } from '../../model/matrix.ts'
import type { Block } from '../../model/merges.ts'
import { attribute, child, childrenOf, type Element, flagAt, numberAt, textOf } from '../../xml/element.ts'
import type { Notes } from '../notes.ts'
import { type Cell, tableFrom } from './cells.ts'
import { officeXml } from './office-xml.ts'
import type { OfficePackage } from './package.ts'
import type { Draft } from './pictures.ts'
import { type SheetFormula, withFormulas } from './sheet-formulas.ts'
import { type CellLook, cellLooks, dayText } from './sheet-values.ts'
import { type Clock, Unreadable } from './unreadable.ts'

export interface SheetName {
  readonly name: string
  readonly isHidden: boolean
}
interface Sheet extends SheetName {
  readonly part: string
}
async function sheetsIn(file: OfficePackage): Promise<readonly Sheet[]> {
  const relations = await file.relations(file.main),
    sheets = childrenOf(child(await file.xml(file.main), 'x:sheets'), 'x:sheet').flatMap((one) => {
      const part = relations.get(attribute(one, 'r:id') ?? '')
      return part?.type !== 'worksheet' || part.isOutside
        ? []
        : [
            {
              name: attribute(one, 'name') ?? 'Sheet',
              isHidden: (attribute(one, 'state') ?? 'visible') !== 'visible',
              part: part.target,
            },
          ]
    })
  if (sheets.length === 0) throw new Unreadable('invalid', 'There are no sheets with cells in this file')
  return sheets
}
export const sheetNames = async (file: OfficePackage): Promise<readonly SheetName[]> =>
  (await sheetsIn(file)).map(({ name, isHidden }) => ({ name, isHidden }))

const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
/**
 * Each element of a name in a long part, one after another, as text. A sheet can have a million rows, and only the
 * ones that are asked for become elements.
 */
function* pieces(text: string, name: string, clock: Clock): Generator<string> {
  const prefix = /<(\w+:)?(?:worksheet|sst)[\s>]/.exec(text.slice(0, 5_000))?.[1] ?? '',
    start = `<${prefix}${name}`,
    end = `</${prefix}${name}>`
  let count = 0
  for (let at = text.indexOf(start); at >= 0; at = text.indexOf(start, at)) {
    if (count++ % 1_000 === 0) clock.check()
    const after = text.charAt(at + start.length)
    if (!/[\s/>]/.test(after)) {
      at += start.length
      continue
    }
    const shut = text.indexOf('>', at)
    if (shut < 0) return
    if (text[shut - 1] === '/') {
      yield text.slice(at, shut + 1)
      at = shut
      continue
    }
    const close = text.indexOf(end, shut)
    if (close < 0) return
    yield text.slice(at, close + end.length)
    at = close + end.length
  }
}
function parsed(piece: string): Element | undefined {
  const prefix = /^<(\w+):/.exec(piece)?.[1],
    space = prefix === undefined ? `xmlns="${main}"` : `xmlns:${prefix}="${main}"`
  const [inside] = officeXml(`<all ${space}>${piece}</all>`).children
  return typeof inside === 'string' ? undefined : inside
}

const columnOf = (letters: string): number =>
  [...letters.toUpperCase()].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0)
interface Region {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}
/** Cells such as A1:D20, or whole columns such as A:D. */
export function regionOf(said: string): Region | undefined {
  const [, a, b, c, d] = /^\$?([a-z]{1,3})\$?(\d{0,7})(?::\$?([a-z]{1,3})\$?(\d{0,7}))?$/i.exec(said.trim()) ?? []
  if (a === undefined) return undefined
  const across = [columnOf(a), columnOf(c ?? a)],
    down = [
      b === '' ? 1 : Number(b),
      c === undefined ? (b === '' ? 1_048_576 : Number(b)) : d === '' ? 1_048_576 : Number(d),
    ]
  if (Math.min(...down) < 1 || Math.max(...across) > 16_384 || Math.max(...down) > 1_048_576) return undefined
  return { left: Math.min(...across), right: Math.max(...across), top: Math.min(...down), bottom: Math.max(...down) }
}

interface Raw {
  readonly column: number
  readonly cell: Element
}
interface RawRow {
  readonly row: number
  readonly height: number
  readonly cells: readonly Raw[]
}
/** The formula that others repeat from their own places. */
interface Shared {
  readonly row: number
  readonly column: number
  readonly text: string
}
const hasValue = ({ cell }: Raw): boolean => ['x:v', 'x:is', 'x:f'].some((name) => child(cell, name) !== undefined)

function cellsIn(row: Element | undefined): readonly Raw[] {
  let column = 0
  return childrenOf(row, 'x:c').map((cell) => {
    const letters = /^([A-Z]{1,3})\d+$/.exec(attribute(cell, 'r') ?? '')?.[1]
    column = letters === undefined ? column + 1 : columnOf(letters)
    return { column, cell }
  })
}
/** The rows of a region, and how many rows with something in them there are in all. */
function rowsIn(text: string, region: Region | undefined, clock: Clock, notes: Notes) {
  const kept: RawRow[] = [],
    shared = new Map<string, Shared>(),
    hidden: number[] = [],
    // One more for the headings, and one more to see that there are others.
    most = mostRows + 2
  let row = 0,
    last = 0
  for (const piece of pieces(text, 'row', clock)) {
    const head = piece.slice(0, piece.indexOf('>') + 1),
      said = Number(/\sr="(\d{1,7})"/.exec(head)?.[1])
    row = Number.isFinite(said) ? said : row + 1
    if (region !== undefined && row > region.bottom) break
    // Cells that are here may repeat a formula of a row that is not.
    if (/\st="shared"/.test(piece))
      for (const { column, cell } of cellsIn(parsed(piece))) {
        const formula = child(cell, 'x:f'),
          name = attribute(formula, 'si')
        if (name !== undefined && textOf(formula) !== '' && attribute(formula, 't') === 'shared')
          shared.set(name, { row, column, text: textOf(formula) })
      }
    if (region !== undefined && row < region.top) continue
    const isFilled = /<(?:\w+:)?(?:v|is|f)[\s>]/.test(piece)
    if (!isFilled && (kept.length === 0 || kept.length >= most) && region === undefined) continue
    if (/\shidden="(?:1|true)"/.test(head)) {
      if (isFilled) {
        notes.add('A hidden row')
        hidden.push(row)
      }
      continue
    }
    if (isFilled) last = row
    if (kept.length >= most) continue
    const parts = parsed(piece),
      cells = cellsIn(parts).filter(
        ({ column }) => region === undefined || (column >= region.left && column <= region.right),
      )
    kept.push({ row, height: ((numberAt(parts, 'ht') ?? 15) * 96) / 72, cells })
  }
  return { kept, last, shared, hidden }
}

/** One sheet, or a region of it, as a table. */
export async function readSheet(
  file: OfficePackage,
  asked: { readonly sheet?: string | undefined; readonly range?: string | undefined },
  notes: Notes,
): Promise<Draft> {
  const sheets = await sheetsIn(file),
    sheet =
      asked.sheet === undefined
        ? (sheets.find(({ isHidden }) => !isHidden) ?? sheets[0])
        : sheets.find(({ name }) => name === asked.sheet)
  if (sheet === undefined)
    throw new Unreadable(
      'invalid',
      `There is no sheet ${asked.sheet?.slice(0, 60)}. This file has ${sheets
        .slice(0, 20)
        .map(({ name }) => name)
        .join(', ')}`,
    )
  const region = asked.range === undefined || asked.range.trim() === '' ? undefined : regionOf(asked.range)
  if (region === undefined && asked.range !== undefined && asked.range.trim() !== '')
    throw new Unreadable('invalid', 'Write the cells as A1:D20')
  const text = (await file.text(sheet.part)) ?? '',
    { clock } = file,
    { kept, last, shared: repeated, hidden: hiddenRows } = rowsIn(text, region, clock, notes)
  const filled = kept.filter(({ cells }) => cells.some(hasValue)),
    first = filled[0]
  if (first === undefined) throw new Unreadable('invalid', 'There is nothing in these cells')

  const widths = new Map<number, number>(),
    hidden = new Set<number>()
  for (const piece of pieces(text.slice(0, 2_000_000), 'col', clock)) {
    const one = parsed(piece),
      from = numberAt(one, 'min') ?? 0,
      to = Math.min(numberAt(one, 'max') ?? 0, 16_384)
    for (let column = from; column <= to; column++) {
      if (flagAt(one, 'hidden') === true) hidden.add(column)
      widths.set(column, (numberAt(one, 'width') ?? 9) * 7 + 5)
    }
  }
  const used = new Set(filled.flatMap(({ cells }) => cells.filter(hasValue).map(({ column }) => column))),
    left = region?.left ?? [...used].reduce((a, b) => Math.min(a, b), Infinity),
    right = Math.min(
      region?.right ?? Infinity,
      [...used].reduce((a, b) => Math.max(a, b), 0),
    ),
    columns: number[] = [],
    hiddenColumns: number[] = []
  let across = 0
  for (let column = left; column <= right; column++) {
    if (hidden.has(column)) {
      if (used.has(column)) {
        notes.add('A hidden column')
        hiddenColumns.push(column)
      }
      continue
    }
    across++
    if (columns.length < mostColumns) columns.push(column)
  }
  if (columns.length === 0) throw new Unreadable('invalid', 'All these columns are hidden')

  const book = child(await file.xml(file.main), 'x:workbookPr'),
    [styles, theme, strings] = await Promise.all(
      ['styles', 'theme', 'sharedStrings'].map((type) => file.related(file.main, type)),
    )
  const looks = cellLooks(
      styles === undefined ? undefined : await file.xml(styles),
      theme === undefined ? undefined : await file.xml(theme),
    ),
    shared = await sharedIn(file, strings, kept)
  const values = new Values(looks, shared, flagAt(book, 'date1904') === true, notes),
    from = kept.indexOf(first),
    rows = kept.slice(from).map(({ cells }) => {
      const byColumn = new Map(cells.map(({ column, cell }) => [column, cell]))
      return columns.map((column) => values.cell(byColumn.get(column)))
    })
  const merges = mergesIn(text, clock)
  // Empty rows at the end were only there for their looks.
  const end = kept.findLastIndex(({ cells }) => cells.some(({ cell }) => child(cell, 'x:f') !== undefined)) - from + 1
  while (rows.length > end && rows.at(-1)?.every(({ value }) => value === null)) rows.pop()
  const [top = [], ...rest] = rows,
    firstMerged = merges.some((one) => one.top <= first.row && one.bottom >= first.row),
    isNamed =
      !firstMerged &&
      rest.length > 0 &&
      top.some(({ value }) => value !== null) &&
      top.every(({ value }) => typeof value !== 'number'),
    down = Math.max(rows.length, last - first.row + 1) - (isNamed ? 1 : 0)
  if (isNamed && top.some(({ fill }) => fill !== undefined)) notes.add('The headings of a table have one colour')
  if (/<(?:\w+:)?drawing\s/.test(text)) notes.add('Charts and pictures that lie on the sheet')
  if (/<(?:\w+:)?conditionalFormatting[\s>]/.test(text)) notes.add('Colours that depend on what is in a cell')
  const inTable = kept.slice(from + (isNamed ? 1 : 0), from + rows.length).slice(0, mostRows),
    rowAt = new Map(inTable.map(({ row }, at) => [row, at])),
    columnAt = new Map(columns.map((column, at) => [column, at]))
  const made = tableFrom(
    {
      rows: isNamed ? rest : rows,
      headings: isNamed ? top.map(({ value }) => String(value ?? '')) : undefined,
      widths: columns.map((column, at) => Math.max(widths.get(column) ?? 72, wholeWidth(rows, at))),
      heights: kept.slice(from + (isNamed ? 1 : 0)).map(({ height }) => height),
      whole: { across, down },
      merges: merges.flatMap((one) => {
        const [down, across] = [placesIn(rowAt, one.top, one.bottom), placesIn(columnAt, one.left, one.right)]
        return down === undefined || across === undefined
          ? []
          : [{ top: down[0], bottom: down[1], left: across[0], right: across[1] }]
      }),
    },
    notes,
  )
  if (made === undefined) throw new Unreadable('invalid', 'There is nothing in these cells')
  const formulas = inTable.flatMap(({ row, cells }, down) =>
    cells.flatMap(({ column, cell }) => {
      const at = columnAt.get(column),
        text = formulaIn(cell, row, column, repeated)
      if (at === undefined || text === undefined) return []
      const value = rows[down + (isNamed ? 1 : 0)]?.[at]?.value ?? null
      return [{ row: down, column: at, text, ...values.result(cell, value) }]
    }),
  )
  if (isNamed && first.cells.some(({ column, cell }) => columnAt.has(column) && child(cell, 'x:f') !== undefined))
    notes.add('A formula became its last result')
  const lastRow = inTable.at(-1)?.row ?? 0,
    matrix = withFormulas(
      made.matrix,
      formulas,
      {
        at: rowAt,
        isLost: (a, b) =>
          (region !== undefined && (a < region.top || b > region.bottom)) ||
          (last > lastRow && b > lastRow) ||
          hiddenRows.some((row) => row >= a && row <= b),
      },
      {
        at: columnAt,
        isLost: (a, b) =>
          (region !== undefined && (a < region.left || b > region.right)) ||
          (across > columns.length && b > (columns.at(-1) ?? 0)) ||
          hiddenColumns.some((column) => column >= a && column <= b),
      },
      notes,
      clock,
    )
  return {
    ...{ id: 'b_1', parent: null, x: 0, y: 0, label: sheet.name.slice(0, 200), clip: true, locked: false },
    ...made,
    matrix,
  }
}

/** How wide a column is that breaks no number, day or other single word. Letters here are larger than in most sheets. */
function wholeWidth(rows: readonly (readonly Cell[])[], at: number): number {
  let widest = 0
  for (const row of rows.slice(0, mostRows)) {
    const said = String(row[at]?.value ?? '')
    if (said !== '' && !/\s/.test(said)) widest = Math.max(widest, widthOf(said.slice(0, 40), 12, true) + 20)
  }
  return Math.min(240, widest)
}
/** The first and the last place of a table that these numbers of the sheet have. */
function placesIn(at: ReadonlyMap<number, number>, from: number, to: number): readonly [number, number] | undefined {
  const places = [...at].flatMap(([number, place]) => (number >= from && number <= to ? [place] : []))
  return places.length === 0 ? undefined : [Math.min(...places), Math.max(...places)]
}
/** The merged cells of a sheet, by its own rows and columns. */
function mergesIn(text: string, clock: Clock): readonly Block[] {
  const found: Block[] = []
  for (const piece of pieces(text, 'mergeCell', clock)) {
    const block = regionOf(attribute(parsed(piece), 'ref') ?? '')
    if (block !== undefined) found.push(block)
    if (found.length >= 20_000) break
  }
  return found
}
/** What a formula says at its own place, or nothing if it is not one or fills several cells at once. */
function formulaIn(
  cell: Element,
  row: number,
  column: number,
  shared: ReadonlyMap<string, Shared>,
): string | undefined {
  const formula = child(cell, 'x:f')
  if (formula === undefined) return undefined
  const said = textOf(formula),
    kind = attribute(formula, 't') ?? 'normal'
  if (kind === 'normal') return said
  const first = kind === 'shared' ? shared.get(attribute(formula, 'si') ?? '') : undefined
  return said !== '' && kind === 'shared'
    ? said
    : first === undefined
      ? ''
      : shiftCells(first.text, column - first.column, row - first.row)
}

/** The texts that these rows use. A workbook keeps every text once, for all of its sheets. */
async function sharedIn(file: OfficePackage, part: string | undefined, rows: readonly RawRow[]) {
  const wanted = new Set(
      rows.flatMap(({ cells }) =>
        cells.flatMap(({ cell }) => (attribute(cell, 't') === 's' ? [Number(textOf(child(cell, 'x:v')))] : [])),
      ),
    ),
    texts = new Map<number, string>()
  if (wanted.size === 0 || part === undefined) return texts
  let index = 0
  for (const piece of pieces((await file.text(part)) ?? '', 'si', file.clock)) {
    if (wanted.has(index)) texts.set(index, writtenIn(parsed(piece)))
    if (texts.size === wanted.size) break
    index++
  }
  return texts
}
/** The letters of a text, without the small ones that say how to read them. */
function writtenIn(holder: Element | undefined): string {
  if (holder === undefined) return ''
  return [holder, ...childrenOf(holder, 'x:r')].flatMap((one) => childrenOf(one, 'x:t').map(textOf)).join('')
}

class Values {
  readonly #looks: readonly CellLook[]
  readonly #shared: ReadonlyMap<number, string>
  readonly #from1904: boolean
  readonly #notes: Notes
  constructor(looks: readonly CellLook[], shared: ReadonlyMap<number, string>, from1904: boolean, notes: Notes) {
    this.#looks = looks
    this.#shared = shared
    this.#from1904 = from1904
    this.#notes = notes
  }
  cell(cell: Element | undefined): Cell {
    if (cell === undefined) return { value: null }
    const look = this.#looks[numberAt(cell, 's') ?? 0]
    return { value: this.#value(cell, look), bold: look?.bold, fill: look?.fill, align: look?.align }
  }
  /** What the file says that a formula gives, where its cell shows this. */
  result(cell: Element, value: Cell['value']): Pick<SheetFormula, 'result' | 'isOther'> {
    const kind = attribute(cell, 't') ?? 'n',
      shape = this.#looks[numberAt(cell, 's') ?? 0]?.shape ?? 'plain'
    if (child(cell, 'x:v') === undefined) return { result: undefined, isOther: shape !== 'plain' && shape !== 'other' }
    return {
      result: kind === 'b' ? value === 'TRUE' : value,
      isOther: kind === 'e' || (kind === 'n' && typeof value !== 'number'),
    }
  }
  #value(cell: Element, look: CellLook | undefined): Cell['value'] {
    const held = child(cell, 'x:v'),
      said = textOf(held),
      kind = attribute(cell, 't') ?? 'n'
    if (kind === 'inlineStr') return writtenIn(child(cell, 'x:is')) || null
    if (said === '') return null
    if (kind === 's') return this.#shared.get(Number(said)) || null
    if (kind === 'b') return said === '1' ? 'TRUE' : 'FALSE'
    if (kind === 'e') this.#notes.add('A cell shows that its formula went wrong')
    const number = Number(said)
    if (kind !== 'n' || !Number.isFinite(number)) return said
    const shape = look?.shape ?? 'plain'
    if (shape !== 'plain' && shape !== 'other') return dayText(number, shape, this.#from1904) ?? number
    if (shape === 'other') this.#notes.add('A number has no currency, percent or other sign of its own')
    // Spreadsheets show 15 digits, so that 0.1 + 0.2 is 0.3.
    return Number(number.toPrecision(15))
  }
}
