import {
  isScattered,
  isSingle,
  type MatrixInput,
  mostRows,
  mostSeries,
  type plotKind,
  stacks,
} from '../../model/matrix.ts'
import {
  at,
  attribute,
  child,
  childrenOf,
  type Element,
  elementsOf,
  everyElement,
  numberAt,
  textOf,
} from '../../xml/element.ts'
import type { Notes } from '../notes.ts'

type Kind = (typeof plotKind)['options'][number]
const kinds: Readonly<Record<string, Kind>> = {
  'c:barChart': 'column',
  'c:bar3DChart': 'column',
  'c:lineChart': 'line',
  'c:line3DChart': 'line',
  'c:areaChart': 'area',
  'c:area3DChart': 'area',
  'c:pieChart': 'pie',
  'c:pie3DChart': 'pie',
  'c:doughnutChart': 'doughnut',
  'c:scatterChart': 'scatter',
  'c:radarChart': 'radar',
  'c:bubbleChart': 'bubble',
}
const kindOf = (layer: Element): Kind | undefined => {
  const kind = kinds[layer.name]
  return kind === 'column' && attribute(child(layer, 'c:barDir'), 'val') === 'bar' ? 'bar' : kind
}
/** The values that a chart was last drawn with, by their place. The workbook behind it is not read. */
function pointsOf(holder: Element | undefined): ReadonlyMap<number, string> {
  const points = new Map<number, string>()
  if (holder === undefined) return points
  for (const one of everyElement(holder)) {
    const index = one.name === 'c:pt' ? numberAt(one, 'idx') : undefined
    if (index !== undefined && index >= 0 && index < 10_000 && !points.has(index))
      points.set(index, textOf(child(one, 'c:v')))
  }
  return points
}
const words = (holder: Element | undefined): string | undefined => {
  if (holder === undefined) return undefined
  const text = [...everyElement(holder)]
    .filter(({ name }) => name === 'a:t' || name === 'c:v')
    .map(textOf)
    .join('')
    .trim()
  return text === '' ? undefined : text.slice(0, 200).toWellFormed()
}

/** The table that a chart of an Office file draws, or nothing if a board has no chart of that kind. */
export function chartTable(space: Element | undefined, notes: Notes): MatrixInput | undefined {
  const chart = child(space, 'c:chart'),
    area = child(chart, 'c:plotArea'),
    drawn = (area === undefined ? [] : elementsOf(area)).filter(({ name }) => name.endsWith('Chart')),
    // Columns with a line over them can come in any order. Of all others only the first is drawn.
    withSeries = (kind: Kind) => drawn.find((layer) => kindOf(layer) === kind && child(layer, 'c:ser') !== undefined),
    columns = withSeries('column'),
    line = columns && withSeries('line'),
    first = line === undefined ? drawn[0] : columns
  if (first === undefined) return undefined
  const known = kindOf(first)
  if (known === undefined) return undefined
  if (drawn.length > (line === undefined ? 1 : 2))
    notes.add('A chart with two kinds of drawing in one shows only the first')
  if (/3D/.test(first.name)) notes.add('A chart with depth is flat')
  const grouping = attribute(child(first, 'c:grouping'), 'val'),
    stacked = grouping === 'stacked' ? 'normal' : grouping === 'percentStacked' ? 'percent' : undefined
  if (stacked !== undefined && !stacks(known)) notes.add('The lines of a stacked line chart are not stacked')
  const own = childrenOf(first, 'c:ser'),
    most = isSingle(known) || isScattered(known) ? 1 : mostSeries,
    over = childrenOf(line, 'c:ser').slice(0, most - 1),
    all = [...own, ...childrenOf(line, 'c:ser')],
    series = [...own.slice(0, most - over.length), ...over]
  if (all.length > most) notes.add(`A chart shows only the first ${most} of its ${all.length} series`)
  const sizes = known === 'bubble' ? pointsOf(child(series[0], 'c:bubbleSize')) : new Map<number, string>(),
    // Without sizes there are only points.
    kind = known === 'bubble' && sizes.size === 0 ? 'scatter' : known,
    isAcross = isScattered(kind)
  const across = isAcross ? 'c:xVal' : 'c:cat',
    up = isAcross ? 'c:yVal' : 'c:val',
    labels = pointsOf(child(series[0], across)),
    values = series.map((one) => pointsOf(child(one, up)))
  const count = Math.max(0, ...[labels, ...values].map((points) => Math.max(-1, ...points.keys()) + 1))
  if (count === 0 || values.length === 0) return undefined
  if (count > mostRows) notes.add(`A chart shows only the first ${mostRows} of its ${count} points`)
  const numberOf = (text: string | undefined): number | null => {
    const value = text === undefined || text.trim() === '' ? Number.NaN : Number(text)
    return Number.isFinite(value) ? value : null
  }
  if (!values.some((points) => [...points.values()].some((text) => numberOf(text) !== null))) return undefined
  const names = series.map((one, index) => words(child(one, 'c:tx')) ?? `Series ${index + 1}`),
    title = words(child(chart, 'c:title')),
    axis = (names: readonly string[]) =>
      words(child(area && elementsOf(area).find(({ name }) => names.includes(name)), 'c:title'))
  const upright = childrenOf(area, 'c:valAx'),
    idsOf = (layer: Element | undefined) => childrenOf(layer, 'c:axId').map((one) => attribute(one, 'val')),
    /** The axis with the numbers of one part of the chart. */
    axisOf = (layer: Element) => upright.find((one) => idsOf(layer).includes(idsOf(one)[0])),
    [left, right] = [axisOf(first), line && axisOf(line)]
  if (line !== undefined && left === right) notes.add('A line over columns has an axis of its own at the right')
  const xTitle = axis(isAcross ? ['c:valAx'] : ['c:catAx', 'c:dateAx']),
    yTitle = words(child(isAcross ? upright[1] : (left ?? upright[0]), 'c:title')),
    rightTitle = left === right ? undefined : words(child(right, 'c:title')),
    idOf = (index: number) => `c_${index + 2}`
  return {
    columns: [
      { id: 'c_1', label: isAcross ? (xTitle ?? 'x') : 'Name', width: 120 },
      ...names.map((label, index) => ({ id: idOf(index), label, width: 100 })),
      ...(kind === 'bubble' ? [{ id: 'c_3', label: 'Size', width: 100 }] : []),
    ],
    rows: Array.from({ length: Math.min(count, mostRows) }, (_, index) => ({
      id: `r_${index + 1}`,
      height: 28,
      cells: [
        isAcross
          ? (numberOf(labels.get(index)) ?? index + 1)
          : (labels.get(index)?.slice(0, 2_000).toWellFormed() ?? String(index + 1)),
        ...values.map((points) => numberOf(points.get(index))),
        ...(kind === 'bubble' ? [numberOf(sizes.get(index))] : []),
      ],
    })),
    plot: {
      kind,
      labels: 'c_1',
      values: names.map((_, index) => idOf(index)),
      ...(stacked === undefined || !stacks(kind) ? {} : { stack: stacked }),
      ...(over.length === 0 ? {} : { lines: over.map((_, index) => idOf(series.length - over.length + index)) }),
      ...(kind === 'bubble' ? { sizes: 'c_3' } : {}),
      ...(title === undefined ? {} : { title }),
      ...(xTitle === undefined ? {} : { xTitle }),
      ...(yTitle === undefined ? {} : { yTitle }),
      ...(rightTitle === undefined || over.length === 0 ? {} : { rightTitle }),
      ...(at(chart, 'c:legend') === undefined ? { legend: false } : { legend: true }),
    },
  } as MatrixInput
}
