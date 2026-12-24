import { z } from 'zod'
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

const text = z.string().max(200)
const unit = z.string().max(8)
/** How a person or an agent asks for a chart. The columns that are left out are chosen from the table. */
export const plotInput = {
  labels: z
    .string()
    .optional()
    .describe('The column with the names. For a scatter or bubble chart: the numbers along x'),
  values: z
    .union([z.string(), z.array(z.string()).min(1).max(mostSeries).readonly()])
    .optional()
    .describe(
      'One column of numbers, or several for several series. pie, doughnut, funnel and waterfall draw one. In a waterfall each number is a change, up or down, and a bar with the total comes last',
    ),
  title: text.optional().describe('Without it: the label of the frame'),
  xTitle: text.optional(),
  yTitle: text.optional(),
  stack: z
    .enum(['normal', 'percent'])
    .optional()
    .describe(
      'For columns, bars and areas with several series: one on top of the other. percent: as shares of 100% of each name. Without it they stand side by side',
    ),
  lines: z
    .array(z.string())
    .min(1)
    .max(mostSeries)
    .readonly()
    .optional()
    .describe(
      'For a column chart: which of the values are lines on an axis of their own at the right, such as a rate over amounts',
    ),
  rightTitle: text.optional().describe('Of the axis at the right, which goes with lines'),
  sizes: z.string().optional().describe('For a bubble chart: the column with how large each bubble is'),
  numbers: z
    .boolean()
    .optional()
    .describe('true writes the number on each mark that has room for it, false on none. Without it: on single series'),
  legend: z.boolean().optional().describe('Without it: a legend for two or more series'),
  format: z.enum(['full', 'compact', 'percent']).optional().describe('compact: 12.5K. percent: 0.25 as 25%'),
  prefix: unit.optional().describe('Before each number, such as $'),
  suffix: unit.optional().describe('After each number, such as " kg"'),
  colours: z
    .array(z.strictObject({ column: z.string(), colour: z.string() }))
    .max(mostSeries)
    .optional()
    .describe(
      'Of some series, by their columns, as hex colours. A theme leaves these as they are. Slices have `slices`',
    ),
  slices: z
    .array(z.strictObject({ row: z.string(), colour: z.string() }))
    .max(mostRows)
    .optional()
    .describe(
      'Of some slices of a pie or doughnut chart, by the rows of the table, as hex colours. The others keep the usual ones',
    ),
}
const asked = z.object({ kind: plotKind, ...plotInput })
type Asked = z.output<typeof asked>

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
    wrong = [...own, ...parts].find((one) => !colour.safeParse(one.colour).success)
  if (wrong !== undefined)
    return refuse('invalid', `${wrong.colour.slice(0, 20)} is not a colour. Write one such as #1d6a8c`)
  const picked = plot.safeParse({
    ...rest,
    labels: names,
    values: series,
    ...(sizes === undefined ? {} : { sizes }),
    ...(own.length === 0 ? {} : { colours: own }),
    ...(parts.length === 0 ? {} : { slices: parts }),
  })
  return picked.success
    ? picked.data
    : refuse(
        'invalid',
        'Choose different columns for the names and the numbers, and one colour for each series or slice',
      )
}

const cleared = {
  title: text.nullable().optional(),
  xTitle: text.nullable().optional(),
  yTitle: text.nullable().optional(),
  stack: plotInput.stack.unwrap().nullable().optional(),
  lines: plotInput.lines.unwrap().nullable().optional(),
  rightTitle: text.nullable().optional(),
  sizes: plotInput.sizes,
  numbers: z.boolean().nullable().optional(),
  legend: z.boolean().nullable().optional(),
  format: plotInput.format.unwrap().nullable().optional(),
  prefix: unit.nullable().optional(),
  suffix: unit.nullable().optional(),
  colours: plotInput.colours.unwrap().nullable().optional(),
  slices: plotInput.slices.unwrap().nullable().optional(),
}
export const plotChange = { kind: plotKind.optional(), labels: plotInput.labels, values: plotInput.values, ...cleared }
const changing = z.object(plotChange)
/** The same chart with some of it changed. */
export function changedPlot(table: Matrix, now: Plot, given: z.output<typeof changing>) {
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
  return pickPlot(table, asked.parse(Object.fromEntries(parts.filter(([, part]) => part != null))))
}
