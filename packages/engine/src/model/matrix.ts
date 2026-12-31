import { Schema } from 'effect'
import { exactly } from '../kernel/define/exactly.ts'
import { lastingId, lastingNumber, lastingText, record } from '../kernel/define/ids.ts'
import { problemsOf } from '../kernel/define/input-problem.ts'
import type { Unread } from '../kernel/define/read-as.ts'
import { areMergesSound } from './merges.ts'
import { colour } from './style.ts'

export const columnId = lastingId('BoardColumn', 'c_')
export const rowId = lastingId('BoardRow', 'r_')
const size = lastingNumber('BoardCellExtent').check(Schema.makeFilter((n) => n > 0 && n <= 1_000_000))
const heading = lastingText('BoardHeading', 256, /\S/).check(Schema.makeFilter((s) => s.isWellFormed()))
const text = lastingText('BoardCellText', 2000).check(Schema.makeFilter((s) => s.isWellFormed()))
/** It begins with "=" and names cells by their IDs. Text that begins with "=" is a cell of text like any other. */
const formula = record({
  formula: lastingText('BoardFormula', 40_000, /^=/).check(Schema.makeFilter((s) => s.isWellFormed())),
})
const cell = Schema.Union([text, lastingNumber('BoardCellNumber'), Schema.Null, formula])
/** What people and agents write in a cell. `written` in formulas.ts makes a cell of it. */
export const inputValue = Schema.Union([
  Schema.String,
  Schema.Finite,
  Schema.Null,
  exactly({
    formula: Schema.String,
    value: Schema.optional(Schema.Unknown.annotate({ description: 'read_board says it. It is not written' })),
    fault: Schema.optional(Schema.String.annotate({ description: 'read_board says it. It is not written' })),
  }),
]).annotate({
  description:
    'Text, a number, null, or a formula such as "=A1+B2*3" or "=SUM(B1:B4)". A is the first column and 1 the first row below the column names. Begin text with \'= if it should begin with = and not be a formula',
})
export const mostColumns = 32
export const mostRows = 256
export const headingHeight = 28

export const plotKind = Schema.Literals([
  ...(['column', 'bar', 'line', 'area', 'pie', 'doughnut', 'scatter'] as const),
  ...(['bubble', 'radar', 'funnel', 'waterfall'] as const),
])
type Kind = typeof plotKind.Type
/** The kinds whose series can stand on top of each other. */
export const stacks = (kind: Kind): boolean => kind === 'column' || kind === 'bar' || kind === 'area'
/** The kinds that draw one series only. */
export const isSingle = (kind: Kind): boolean =>
  kind === 'pie' || kind === 'doughnut' || kind === 'funnel' || kind === 'waterfall'
/** The kinds with numbers along both axes, instead of names. */
export const isScattered = (kind: Kind): boolean => kind === 'scatter' || kind === 'bubble'
export const mostSeries = 8
const words = lastingText('ChartWords', 200).check(Schema.makeFilter((s) => s.isWellFormed()))
const unit = lastingText('ChartUnit', 8).check(Schema.makeFilter((s) => s.isWellFormed()))
/** Which columns a chart draws and how it says them. */
export const plot = record({
  kind: plotKind,
  labels: columnId,
  values: Schema.Union([
    columnId,
    Schema.Array(columnId).check(Schema.isMinLength(1), Schema.isMaxLength(mostSeries)).annotate({ readOnly: true }),
  ]),
  title: Schema.optional(words),
  xTitle: Schema.optional(words),
  yTitle: Schema.optional(words),
  /** Each series on top of the one before, as it is or as its share of all of them. */
  stack: Schema.optional(Schema.Literals(['normal', 'percent'])),
  /** Series that are lines on an axis of their own at the right, over the columns of the others. */
  lines: Schema.optional(
    Schema.Array(columnId).check(Schema.isMinLength(1), Schema.isMaxLength(mostSeries)).annotate({ readOnly: true }),
  ),
  rightTitle: Schema.optional(words),
  /** How large the bubbles are. */
  sizes: Schema.optional(columnId),
  /** Whether numbers stand on the marks. Without it only where a single series has room for them. */
  numbers: Schema.optional(Schema.Boolean),
  legend: Schema.optional(Schema.Boolean),
  format: Schema.optional(Schema.Literals(['full', 'compact', 'percent'])),
  prefix: Schema.optional(unit),
  suffix: Schema.optional(unit),
  /** Of series that somebody coloured. */
  colours: Schema.optional(
    Schema.Array(record({ column: columnId, colour }))
      .check(Schema.isMinLength(1), Schema.isMaxLength(mostSeries))
      .annotate({ readOnly: true }),
  ),
  /** Of slices that somebody coloured. A row that is gone has no slice, and gets its colour back if it returns. */
  slices: Schema.optional(
    Schema.Array(record({ row: rowId, colour }))
      .check(Schema.isMinLength(1), Schema.isMaxLength(mostRows))
      .annotate({ readOnly: true }),
  ),
}).check(
  Schema.makeFilter(({ kind, labels, values, lines = [], colours = [], slices = [] }) => {
    const all: readonly string[] = [labels, values].flat(),
      series: readonly string[] = [values].flat()
    return (
      new Set(all).size === all.length &&
      new Set(colours.map(({ column }) => column)).size === colours.length &&
      new Set(slices.map(({ row }) => row)).size === slices.length &&
      (lines.length === 0 || (kind === 'column' && lines.length < series.length)) &&
      new Set(lines).size === lines.length &&
      lines.every((id) => series.includes(id))
    )
  }),
)
export type Plot = typeof plot.Type
export const seriesOf = ({ values }: Pick<Plot, 'values'>): readonly string[] => [values].flat()
/** The chart when a column is gone. Nothing if it cannot be without it. */
export function plotWithout({ colours = [], lines = [], sizes, ...plot }: Plot, column: string): Plot | undefined {
  const values = [plot.values].flat().filter((one) => one !== column),
    own = colours.filter((one) => one.column !== column),
    onRight = lines.filter((one) => one !== column),
    { rightTitle, ...rest } = plot
  if (plot.labels === column || values.length === 0) return undefined
  return {
    ...(onRight.length > 0 && onRight.length < values.length
      ? { ...plot, values, lines: onRight }
      : { ...rest, values }),
    // Bubbles without a size are points.
    ...(sizes === undefined ? {} : sizes === column ? { kind: 'scatter' as const } : { sizes }),
    ...(own.length === 0 ? {} : { colours: own }),
  }
}

export const align = Schema.Literals(['left', 'center', 'right'])
export const vertical = Schema.Literals(['top', 'middle', 'bottom'])
export const [smallestLetters, usualLetters, largestLetters] = [8, 12, 72]
const line = Schema.Union([colour, Schema.Literals(['ink', 'none'])])
/** The sides of a cell that do not have the usual thin line: a colour, that of the letters, or no line. */
const lines = record({
  top: Schema.optional(line),
  right: Schema.optional(line),
  bottom: Schema.optional(line),
  left: Schema.optional(line),
}).check(Schema.makeFilter((sides) => Object.values(sides).some((side) => side !== undefined)))
export type Lines = typeof lines.Type
/** How one cell looks. What looks as usual is not in it. */
export const lookFields = {
  fill: Schema.optional(colour),
  colour: Schema.optional(colour),
  bold: Schema.optional(Schema.Literal(true)),
  italic: Schema.optional(Schema.Literal(true)),
  underline: Schema.optional(Schema.Literal(true)),
  size: Schema.optional(
    lastingNumber('BoardLetterSize').check(Schema.makeFilter((n) => n >= smallestLetters && n <= largestLetters)),
  ),
  align: Schema.optional(align),
  vertical: Schema.optional(Schema.Literals(['top', 'bottom'])),
  lines: Schema.optional(lines),
}
const look = record({ column: columnId, ...lookFields })
export type Look = typeof look.Type
/** Cells that are one, from the first to the last. What is written stands in the first, and the others are empty. */
const merge = record({ row: rowId, column: columnId, toRow: rowId, toColumn: columnId })
export type Merge = typeof merge.Type
export const mostMerges = 512
export const filterTests = Schema.Literals(['contains', 'is', 'empty', 'larger', 'smaller'])
/** Rows that do not match are out of sight for everyone. They stay in the table and in its sums. */
const filter = record({
  column: columnId,
  test: filterTests,
  /** Not for "empty". */
  value: Schema.optional(Schema.Union([text, lastingNumber('BoardCellNumber')])),
})
export type Filter = typeof filter.Type
const columns = Schema.Array(record({ id: columnId, label: heading, width: size }))
  .check(Schema.isMinLength(1), Schema.isMaxLength(mostColumns))
  .annotate({ readOnly: true })
const rows = Schema.Array(
  record({
    id: rowId,
    height: size,
    cells: Schema.Array(cell)
      .check(Schema.isMinLength(1), Schema.isMaxLength(mostColumns))
      .annotate({ readOnly: true }),
    looks: Schema.optional(Schema.Array(look).check(Schema.isMaxLength(mostColumns)).annotate({ readOnly: true })),
  }),
)
  .check(Schema.isMinLength(1), Schema.isMaxLength(mostRows))
  .annotate({ readOnly: true })

/** The first column as names, the last row as totals, and a tint on every second row. */
const tableLooks = {
  headingColumn: Schema.optional(Schema.Literal(true)),
  footer: Schema.optional(Schema.Literal(true)),
  stripes: Schema.optional(Schema.Literal(true)),
}
export const tableLookNames = ['headingColumn', 'footer', 'stripes'] as const
/** "heading: false" draws the table without its row of column names. */
export const matrix = record({
  columns,
  rows,
  heading: Schema.optional(Schema.Literal(false)),
  ...tableLooks,
  filter: Schema.optional(
    Schema.Array(filter).check(Schema.isMinLength(1), Schema.isMaxLength(mostColumns)).annotate({ readOnly: true }),
  ),
  plot: Schema.optional(plot),
  merges: Schema.optional(
    Schema.Array(merge).check(Schema.isMinLength(1), Schema.isMaxLength(mostMerges)).annotate({ readOnly: true }),
  ),
}).check(
  Schema.makeFilter((data) => {
    const keys = new Set<string>(data.columns.map((c) => c.id))
    if (
      keys.size !== data.columns.length ||
      new Set(data.rows.map((r) => r.id)).size !== data.rows.length ||
      data.rows.some(
        ({ cells, looks = [] }) =>
          cells.length !== data.columns.length ||
          new Set(looks.map((one) => one.column)).size !== looks.length ||
          looks.some((one) => !keys.has(one.column)),
      )
    )
      return false
    const filtered = (data.filter ?? []).map(({ column }) => column)
    if (new Set(filtered).size !== filtered.length || filtered.some((id) => !keys.has(id))) return false
    return (
      data.plot === undefined ||
      [data.plot.labels, ...seriesOf(data.plot), ...(data.plot.sizes === undefined ? [] : [data.plot.sizes])].every(
        (id) => keys.has(id),
      )
    )
  }),
  Schema.makeFilter(areMergesSound, { at: ['merges'] }),
)
/** What to put right in a table that cannot be. */
export function badTable(unread: Unread): string {
  const [problem] = problemsOf(unread),
    path = problem?.path ?? [],
    part = path.findLast((step) => typeof step === 'string')
  if (path[0] === 'merges')
    return 'Merged cells are whole blocks of two cells or more, from the first row and column to the last. They cannot lie over each other'
  if (path[0] === 'plot') return 'A chart needs different columns for its labels and its values'
  if (part === 'label') return 'Give each column a name of at most 256 letters'
  if (part === 'width' || part === 'height') return 'Give each row and column a size above 0'
  if (part === 'id') return 'Write the ID of a column as c_ and the ID of a row as r_, and then letters or digits'
  if (part === 'formula') return 'This formula is too long'
  if (part === 'cells' && path.length > 3) return 'Write at most 2,000 letters in a cell'
  if (part === 'columns' || part === 'rows') return `A table has 1 to ${mostColumns} columns and 1 to ${mostRows} rows`
  if (part === 'size') return `Letters in a table are ${smallestLetters} to ${largestLetters} large`
  if (part === 'looks' || path.includes('looks'))
    return 'Give the looks of a row a column of this table and hex colours'
  return 'Give each row and column an ID of its own, and each row one cell for each column'
}
export type Matrix = typeof matrix.Type
export type MatrixInput = typeof matrix.Encoded
/** What a cell holds: words, a number, nothing, or a formula. */
export type Cell = Matrix['rows'][number]['cells'][number]

export const headingOf = (table: Pick<Matrix, 'heading'>): number => (table.heading === false ? 0 : headingHeight)
/** The first free ID such as "c_4". */
export function nextId(prefix: 'c_' | 'r_', used: readonly { readonly id: string }[]): string {
  const taken = new Set(used.map(({ id }) => id))
  let n = used.length + 1
  while (taken.has(prefix + n)) n++
  return prefix + n
}
