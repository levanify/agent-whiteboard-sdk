import { Result, Schema } from 'effect'
import { exactly } from '../kernel/define/exactly.ts'
import { isUpTo } from '../kernel/define/formats.ts'
import { mustBe } from '../kernel/define/must-be.ts'
import { readAs } from '../kernel/define/read-as.ts'
import { type Refusal, refuse } from '../kernel/define/refusal.ts'
import { shownTable } from './formula/results.ts'
import {
  isScattered,
  isSingle,
  type Matrix,
  mostRows,
  mostSeries,
  type Plot,
  plot,
  plotKind,
  seriesOf,
  stacks,
} from './matrix.ts'
import { colour } from './style.ts'

const text = Schema.String.check(isUpTo(200))
const unit = Schema.String.check(isUpTo(8))
/** The parts of a chart that can be taken away again. */
const parts = {
  stack: Schema.Literals(['normal', 'percent']),
  lines: Schema.Array(Schema.String)
    .check(Schema.isMinLength(1), Schema.isMaxLength(mostSeries))
    .annotate({ readOnly: true }),
  format: Schema.Literals(['full', 'compact', 'percent']),
  colours: Schema.Array(exactly({ column: Schema.String, colour: Schema.String })).check(
    Schema.isMaxLength(mostSeries),
  ),
  slices: Schema.Array(exactly({ row: Schema.String, colour: Schema.String })).check(Schema.isMaxLength(mostRows)),
}
/** How a person or an agent asks for a chart. The columns that are left out are chosen from the table. */
export const plotInput = {
  labels: Schema.optional(
    Schema.String.annotate({
      description: 'The column with the names. For a scatter or bubble chart: the numbers along x',
    }),
  ),
  values: Schema.optional(
    Schema.Union([
      Schema.String,
      Schema.Array(Schema.String)
        .check(Schema.isMinLength(1), Schema.isMaxLength(mostSeries))
        .annotate({ readOnly: true }),
    ]).annotate({
      description:
        'One column of numbers, or several for several series. pie, doughnut, funnel and waterfall draw one. In a waterfall each number is a change, up or down, and a bar with the total comes last',
    }),
  ),
  title: Schema.optional(text.annotate({ description: 'Without it: the label of the frame' })),
  xTitle: Schema.optional(text),
  yTitle: Schema.optional(text),
  stack: Schema.optional(
    parts.stack.annotate({
      description:
        'For columns, bars and areas with several series: one on top of the other. percent: as shares of 100% of each name. Without it they stand side by side',
    }),
  ),
  lines: Schema.optional(
    parts.lines.annotate({
      description:
        'For a column chart: which of the values are lines on an axis of their own at the right, such as a rate over amounts',
    }),
  ),
  rightTitle: Schema.optional(text.annotate({ description: 'Of the axis at the right, which goes with lines' })),
  sizes: Schema.optional(
    Schema.String.annotate({ description: 'For a bubble chart: the column with how large each bubble is' }),
  ),
  numbers: Schema.optional(
    Schema.Boolean.annotate({
      description:
        'true writes the number on each mark that has room for it, false on none. Without it: on single series',
    }),
  ),
  legend: Schema.optional(Schema.Boolean.annotate({ description: 'Without it: a legend for two or more series' })),
  format: Schema.optional(parts.format.annotate({ description: 'compact: 12.5K. percent: 0.25 as 25%' })),
  prefix: Schema.optional(unit.annotate({ description: 'Before each number, such as $' })),
  suffix: Schema.optional(unit.annotate({ description: 'After each number, such as " kg"' })),
  colours: Schema.optional(
    parts.colours.annotate({
      description:
        'Of some series, by their columns, as hex colours. A theme leaves these as they are. Slices have `slices`',
    }),
  ),
  slices: Schema.optional(
    parts.slices.annotate({
      description:
        'Of some slices of a pie or doughnut chart, by the rows of the table, as hex colours. The others keep the usual ones',
    }),
  ),
}
const asked = Schema.Struct({ kind: plotKind, ...plotInput })
type Asked = typeof asked.Type

export function pickPlot(
  table: Matrix,
  { labels, values, colours = [], slices = [], ...rest }: Asked,
): Plot | Refusal<'invalid' | 'deleted'> {
  if (rest.stack !== undefined && !stacks(rest.kind))
    return refuse('invalid', 'Only column, bar and area charts can be stacked. Leave stack out, or choose one of these')
  const { rows } = shownTable(table)
  if (rest.lines !== undefined && rest.kind !== 'column')
    return refuse('invalid', 'Lines on an axis at the right go with a column chart. Leave lines out, or choose column')
  if (rest.rightTitle !== undefined && rest.lines === undefined)
    return refuse('invalid', 'rightTitle goes with lines, which have the axis at the right')
  if (rest.sizes !== undefined && rest.kind !== 'bubble')
    return refuse('invalid', 'Only a bubble chart has sizes. Leave sizes out, or choose bubble')
  const holds = (type: 'number' | 'string') =>
    table.columns.filter((_, at) => rows.some(({ cells }) => typeof cells[at] === type)).map(({ id }): string => id)
  const numbers = holds('number'),
    ids = table.columns.map(({ id }): string => id),
    chosen = values === undefined ? undefined : [values].flat()
  const isScatter = isScattered(rest.kind),
    candidates = isScatter ? numbers : [...holds('string').filter((id) => !numbers.includes(id)), ...ids]
  const names = labels ?? candidates.find((id) => chosen?.includes(id) !== true)
  // The last column of numbers is the size of bubbles, unless somebody says which.
  const most = isSingle(rest.kind) || rest.kind === 'bubble' ? 1 : mostSeries
  const series = chosen ?? numbers.filter((id) => id !== names).slice(0, most)
  if ([names, ...series].some((id) => id !== undefined && !ids.includes(id)))
    return refuse('deleted', 'Choose columns of this table by their IDs')
  if (names === undefined || series.length === 0 || series.some((id) => !numbers.includes(id)))
    return refuse('invalid', 'A chart needs a column with numbers and another column for the names. Fill them in first')
  if (isScatter && !numbers.includes(names))
    return refuse('invalid', 'A scatter chart needs two columns with numbers. Fill them in first')
  const sizes =
    rest.kind === 'bubble' ? (rest.sizes ?? numbers.find((id) => id !== names && !series.includes(id))) : undefined
  if (rest.kind === 'bubble' && (sizes === undefined || !numbers.includes(sizes)))
    return refuse('invalid', 'A bubble chart needs three columns with numbers: along x, along y, and for the sizes')
  if (rest.lines?.some((id) => !series.includes(id)) || (rest.lines && rest.lines.length >= series.length))
    return refuse('invalid', 'lines names some of the values, and at least one of them stays a column')
  const own = colours.filter(({ column }) => series.includes(column)),
    parts = slices.filter(({ row }) => table.rows.some(({ id }) => id === row)),
    wrong = [...own, ...parts].find((one) => Result.isFailure(readAs(colour, one.colour)))
  if (wrong !== undefined)
    return refuse('invalid', `${wrong.colour.slice(0, 20)} is not a colour. Write one such as #1d6a8c`)
  const picked = readAs(plot, {
    ...rest,
    labels: names,
    values: series,
    ...(sizes === undefined ? {} : { sizes }),
    ...(own.length === 0 ? {} : { colours: own }),
    ...(parts.length === 0 ? {} : { slices: parts }),
  })
  return Result.isSuccess(picked)
    ? picked.success
    : refuse(
        'invalid',
        'Choose different columns for the names and the numbers, and one colour for each series or slice',
      )
}

const cleared = {
  title: Schema.optional(Schema.NullOr(text)),
  xTitle: Schema.optional(Schema.NullOr(text)),
  yTitle: Schema.optional(Schema.NullOr(text)),
  stack: Schema.optional(Schema.NullOr(parts.stack)),
  lines: Schema.optional(Schema.NullOr(parts.lines)),
  rightTitle: Schema.optional(Schema.NullOr(text)),
  sizes: plotInput.sizes,
  numbers: Schema.optional(Schema.NullOr(Schema.Boolean)),
  legend: Schema.optional(Schema.NullOr(Schema.Boolean)),
  format: Schema.optional(Schema.NullOr(parts.format)),
  prefix: Schema.optional(Schema.NullOr(unit)),
  suffix: Schema.optional(Schema.NullOr(unit)),
  colours: Schema.optional(Schema.NullOr(parts.colours)),
  slices: Schema.optional(Schema.NullOr(parts.slices)),
}
export const plotChange = {
  kind: Schema.optional(plotKind),
  labels: plotInput.labels,
  values: plotInput.values,
  ...cleared,
}
const changing = Schema.Struct(plotChange)
/** The same chart with some of it changed. */
export function changedPlot(table: Matrix, now: Plot, given: typeof changing.Type) {
  const kind = given.kind ?? now.kind,
    // The names below columns are not the numbers along the x of a scatter chart, so these are chosen anew.
    columns =
      isScattered(kind) !== isScattered(now.kind)
        ? {}
        : // One of the series may become the size of the bubbles.
          {
            labels: now.labels,
            values: kind !== now.kind && kind === 'bubble' ? seriesOf(now).slice(0, 1) : seriesOf(now),
          }
  // What goes with one kind only is gone with it, unless somebody asks for it again.
  const series = given.values === undefined ? seriesOf(now) : [given.values].flat(),
    kept = kind === 'column' ? now.lines?.filter((id) => series.includes(id)) : undefined,
    lines = kept !== undefined && kept.length > 0 && kept.length < series.length ? kept : undefined,
    own = {
      stack: stacks(kind) ? now.stack : undefined,
      lines,
      rightTitle:
        given.lines != null || (lines !== undefined && given.lines === undefined) ? now.rightTitle : undefined,
      sizes: kind === 'bubble' ? now.sizes : undefined,
    }
  const parts = Object.entries({ ...now, labels: undefined, values: undefined, ...columns, ...own, ...given, kind })
  return pickPlot(table, mustBe(asked, Object.fromEntries(parts.filter(([, part]) => part != null))))
}
