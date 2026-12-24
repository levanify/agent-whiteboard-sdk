import { readDown, shownTable } from '../model/formula/results.ts'
import { isScattered, isSingle, type Matrix, type Plot, seriesOf } from '../model/matrix.ts'
import type { Style } from '../model/style.ts'
import { type Box, count, type Drawn, Numbers, type Pen, point, type Series, seriesAt, swatch } from './chart-parts.ts'
import { drawFunnel, drawRadar, drawWaterfall } from './chart-shapes.ts'
import { isDark } from './ink.ts'
import type { Mark } from './mark.ts'
import { fitted, widthOf } from './measure.ts'
import { isShort, numberText } from './number-text.ts'
import { lettersOn, type Palette, paletteOf, pensOf, seriesColours } from './palette.ts'
import { type Scale, scaleAround, scaleFor, stepsOf } from './scale.ts'

/** Whether a slice needs white letters. */
const isDeep = (colour: string): boolean =>
  colour === '#ec4647' || colour === '#008a17' || colour === '#257de0' || isDark(colour)

interface Size {
  readonly label: string
  readonly style?: Style | undefined
  readonly width: number
  readonly height: number
}
/** From where to where a value is drawn: from zero, or on top of the series before it. */
interface Band {
  readonly from: number
  readonly to: number
}
/** Values below zero are stacked downwards from it. For an area all of them add up to one line. */
function bandsOf(series: readonly Series[], { kind, stack }: Plot): readonly (readonly (Band | undefined)[])[] {
  if (stack === undefined)
    return series.map(({ values }) => values.map((value) => (value === undefined ? undefined : { from: 0, to: value })))
  const up = new Map<number, number>(),
    down = new Map<number, number>()
  const wholes = (series[0]?.values ?? []).map((_, at) =>
    series.reduce((sum, { values }) => sum + Math.abs(values[at] ?? 0), 0),
  )
  return series.map(({ values }) =>
    values.map((value, at) => {
      if (value === undefined && kind !== 'area') return undefined
      const whole = stack === 'percent' ? wholes[at] || 1 : 1,
        sums = kind !== 'area' && (value ?? 0) < 0 ? down : up,
        from = sums.get(at) ?? 0,
        to = from + (value ?? 0) / whole
      sums.set(at, to)
      return { from, to }
    }),
  )
}
/** With some room at both ends, so that bubbles do not reach out of the chart. */
const roomAround = (values: readonly number[]): Scale => {
  const [low, high] = [Math.min(...values), Math.max(...values)],
    more = (high - low) * 0.1
  return values.length === 0 ? scaleAround(values) : scaleAround([low - more, high + more])
}
/** Quarters from 0 to 100 %, and below zero as well if there is anything. */
const sharesScale = (bands: readonly Band[]): Scale => ({
  from: bands.some(({ to }) => to < 0) ? -1 : 0,
  to: bands.some(({ to }) => to < 0) && !bands.some(({ to }) => to > 0) ? 0 : 1,
  step: 0.25,
})

export function drawChart(frame: Size, source: Matrix | undefined, plot: Plot): Drawn {
  const { width, height } = frame,
    table = source && shownTable(source),
    title = plot.title ?? frame.label
  const look = paletteOf(frame.style),
    { soft, base } = look,
    pens = pensOf(look),
    { text, line } = pens
  const pen: Pen = {
    ...pens,
    look,
    marks: title === '' ? [] : [pens.heading(fitted(title, width - 24, 14, true))],
    spots: [],
  }
  const middle = (says: string): Drawn => {
    pen.marks.push(text(width / 2, height / 2 + 4, fitted(says, width - 24), { 'text-anchor': 'middle', fill: soft }))
    return pen
  }
  if (source === undefined || table === undefined) return middle('The table of this chart is gone')
  const names = table.columns.findIndex((column) => column.id === plot.labels),
    asked = seriesOf(plot),
    present = asked.filter((id) => table.columns.some((column) => column.id === id)),
    isRound = plot.kind === 'pie' || plot.kind === 'doughnut'
  const cells = (id: string) => {
    const at = table.columns.findIndex((column) => column.id === id)
    return table.rows.map((row) => row.cells[at] ?? null)
  }
  const numbersIn = (id: string) => cells(id).map((cell) => (typeof cell === 'number' ? cell : undefined))
  const drawnColumns = isSingle(plot.kind) ? present.slice(0, 1) : present
  const series: readonly Series[] = drawnColumns.map((id, index) => ({
    colour: plot.colours?.find(({ column }) => column === id)?.colour ?? seriesAt(look, index),
    name: table.columns.find((column) => column.id === id)?.label ?? '',
    values: numbersIn(id),
    isLine: plot.lines?.some((one) => one === id) === true,
  }))
  const labels =
    names < 0
      ? table.rows.map((_, index) => String(index + 1))
      : table.rows.map((_, row) => String(readDown(table, row, names) ?? ''))
  const isAcross = isScattered(plot.kind),
    across = isAcross ? numbersIn(plot.labels) : [],
    sizes = plot.sizes === undefined ? undefined : numbersIn(plot.sizes),
    hasSizes = table.columns.some((column) => column.id === plot.sizes)

  // What a reader could take for a zero or miss altogether is said below the chart.
  const left: string[] = []
  const words = drawnColumns.flatMap(cells).filter((cell) => typeof cell === 'string' && cell.trim() !== '').length
  if (words > 0)
    left.push(`${count(words, 'cell')} with text instead of a number ${words === 1 ? 'is' : 'are'} left out`)
  if (isAcross) {
    const lone = series.flatMap(({ values }) =>
      values.filter((value, at) => value !== undefined && across[at] === undefined),
    ).length
    if (lone > 0) left.push(`${count(lone, 'point')} without a number along x ${lone === 1 ? 'is' : 'are'} left out`)
  }
  if (sizes !== undefined && hasSizes) {
    const flat = across.filter((x, at) => {
      const size = sizes[at] ?? 0
      return x !== undefined && size <= 0 && series.some(({ values }) => values[at] !== undefined)
    }).length
    if (flat > 0) left.push(`${count(flat, 'bubble')} without a size above 0 ${flat === 1 ? 'is' : 'are'} left out`)
  }
  if (isRound || plot.kind === 'funnel') {
    const below = series[0]?.values.filter((value) => value !== undefined && value < 0).length ?? 0
    if (below > 0)
      left.push(`${count(below, 'negative number')} cannot be shown ${isRound ? 'as a slice' : 'in a funnel'}`)
  }
  if (isSingle(plot.kind) && present.length > 1) left.push(`Only ${series[0]?.name} is shown`)
  if (present.length < asked.length || names < 0 || (plot.sizes !== undefined && !hasSizes))
    left.push('A column of this chart is gone')
  if (series.every(({ values }) => values.every((value) => value === undefined)))
    return middle('This chart has no numbers to show yet')

  let bottom = height - 10
  for (const says of left.toReversed()) {
    pen.marks.push(text(12, bottom + 2, fitted(says, width - 24, 11), { 'font-size': 11, fill: soft }))
    bottom -= 15
  }
  const top = title === '' ? 14 : 36
  if (isRound) {
    drawSlices(pen, plot, slicesOf(source, plot, look), { left: 12, top, right: width - 12, bottom })
    return pen
  }
  if (plot.kind === 'funnel' || plot.kind === 'waterfall') {
    const box = { left: 12, top, right: width - 16, bottom },
      { footer } = table
    if (plot.kind === 'funnel') drawFunnel(pen, plot, labels, series[0], box)
    else drawWaterfall(pen, plot, labels, series[0], box, footer === true)
    return pen
  }
  const hasLegend = plot.legend ?? series.length > 1
  let y = top
  if (hasLegend) {
    let x = 12
    for (const [index, { name, colour, isLine }] of series.entries()) {
      const says = fitted(name, Math.min(180, width - 40)),
        long = 16 + widthOf(says, 12) + 14
      if (x > 12 && x + long > width - 4) {
        x = 12
        y += 18
      }
      pen.marks.push(
        ...(isAcross || isLine || plot.kind === 'radar'
          ? [
              ...(isLine ? [{ ...line(x - 1, y + 3, x + 11, y + 3, colour) }] : []),
              point(x + 5, y + 3, index, colour, base),
            ]
          : [swatch(x, y - 2, colour)]),
        text(x + 16, y + 7, says),
      )
      x += long
    }
    y += 22
  }
  if (plot.kind === 'radar') {
    drawRadar(pen, plot, labels, series, { left: 12, top: y, right: width - 12, bottom })
    return pen
  }
  drawAxes(
    pen,
    plot,
    labels,
    series,
    across,
    { left: 12, top: y, right: width - 16, bottom },
    names < 0 ? '' : (table.columns[names]?.label ?? ''),
    hasSizes && sizes !== undefined
      ? { sizes, name: table.columns.find((column) => column.id === plot.sizes)?.label ?? '' }
      : undefined,
  )
  return pen
}

function drawAxes(
  pen: Pen,
  plot: Plot,
  labels: readonly string[],
  series: readonly Series[],
  across: readonly (number | undefined)[],
  outer: Box,
  labelsName: string,
  bubbles: { readonly sizes: readonly (number | undefined)[]; readonly name: string } | undefined,
): void {
  const { marks, spots, text, line, look } = pen,
    { soft, base, axis, grid } = look
  const { kind } = plot,
    sideways = kind === 'bar',
    isScatter = isScattered(kind),
    onLeft = series.filter(({ isLine }) => !isLine),
    onRight = series.filter(({ isLine }) => isLine),
    single = series.length === 1 ? series[0] : undefined
  const isDrawn = (at: number) => !isScatter || (across[at] !== undefined && (!bubbles || (bubbles.sizes[at] ?? 0) > 0))
  const valuesOf = (some: readonly Series[]) =>
      some.flatMap(({ values }) => values.filter((value, at) => value !== undefined && isDrawn(at)) as number[]),
    all = valuesOf(onLeft)
  const isShares = plot.stack === 'percent',
    stacked = bandsOf(onLeft, plot),
    plain = bandsOf(onRight, { ...plot, stack: undefined }),
    // One for each series, in their order.
    bands = series.map((one) => (one.isLine ? plain[onRight.indexOf(one)] : stacked[onLeft.indexOf(one)]) ?? []),
    drawn = bands.flatMap((one) => one.filter((band) => band !== undefined))
  const scale = isScatter
      ? bubbles === undefined
        ? scaleAround(all)
        : roomAround(all)
      : isShares
        ? sharesScale(drawn)
        : scaleFor(plot.stack === undefined ? all : drawn.map(({ to }) => to)),
    steps = stepsOf(scale),
    short = isShort(isShares ? all : steps, plot)
  const right = onRight.length === 0 ? undefined : scaleFor(valuesOf(onRight)),
    rightSteps = right === undefined ? [] : stepsOf(right),
    // The unit of the columns, such as $, says nothing about a rate.
    rightText = (value: number) => numberText(value, {}, isShort(rightSteps, {}))
  const written = (value: number) => numberText(value, plot, short),
    says = (value: number) => (isShares ? `${Math.round(value * 100)}%` : written(value)),
    exact = (value: number) => numberText(value, { ...plot, format: plot.format === 'percent' ? 'percent' : 'full' })
  /** What a mark stands for, with its share where that is what is drawn. */
  const pointed = (index: number, at: number, value: number) => {
    const { from = 0, to = 0 } = bands[index]?.[at] ?? {},
      isLine = series[index]?.isLine === true,
      share = isShares && !isLine ? ` (${Math.round(Math.abs(to - from) * 100)}%)` : ''
    return `${labels[at]}, ${series[index]?.name ?? ''} ${isLine ? numberText(value) : exact(value)}${share}`
  }
  const widest = Math.max(...steps.map((step) => widthOf(says(step), 12)))
  // The axis with the numbers is upright, except for bars.
  const numbersTitle = plot.yTitle ?? (onLeft.length === 1 ? (onLeft[0]?.name ?? '') : ''),
    namesTitle = plot.xTitle ?? (isScatter ? labelsName : '')
  const rightTitle =
    right === undefined ? '' : (plot.rightTitle ?? (onRight.length === 1 ? (onRight[0]?.name ?? '') : ''))
  const rightRoom =
    right === undefined
      ? 0
      : Math.max(...rightSteps.map((step) => widthOf(rightText(step), 12))) + 8 + (rightTitle === '' ? 0 : 18)
  const [below, beside] = sideways ? [numbersTitle, namesTitle] : [namesTitle, numbersTitle]
  const names = sideways
    ? Math.min(140, (outer.right - outer.left) * 0.35, Math.max(...labels.map((one) => widthOf(one, 12))))
    : widest
  const ends = kind === 'line' || kind === 'area' ? endLabels(series) : 0
  const wide = (bubbles === undefined ? scaleAround : roomAround)(
      isScatter
        ? (across.filter(
            (value, at) => value !== undefined && isDrawn(at) && series.some(({ values }) => values[at] !== undefined),
          ) as number[])
        : [],
    ),
    wideSteps = stepsOf(wide),
    shortX = isShort(wideSteps, {}),
    saysX = (value: number) => numberText(value, {}, shortX),
    lowest = sideways ? steps.map(says) : isScatter ? wideSteps.map(saysX) : [],
    widestLow = Math.max(0, ...lowest.map((one) => widthOf(one, 12)))
  const box = {
    left: outer.left + names + 8 + (beside === '' ? 0 : 18),
    top: outer.top + 6,
    right: outer.right - ends - rightRoom - widestLow / 2,
    bottom: outer.bottom - 18 - (below === '' ? 0 : 18),
  }
  if (box.right - box.left < 24 || box.bottom - box.top < 24) return
  if (below !== '')
    marks.push(
      text((box.left + box.right) / 2, outer.bottom - 2, fitted(below, box.right - box.left), {
        'text-anchor': 'middle',
        fill: soft,
      }),
    )
  const upright = (x: number, says: string) => {
    const y = (box.top + box.bottom) / 2
    marks.push(
      text(x, y, fitted(says, box.bottom - box.top), {
        'text-anchor': 'middle',
        fill: soft,
        transform: `rotate(-90 ${x} ${y})`,
      }),
    )
  }
  if (beside !== '') upright(outer.left + 8, beside)
  if (rightTitle !== '') upright(outer.right + 6, rightTitle)
  const share = (value: number, { from, to }: Scale) => (value - from) / (to - from)
  const along = (value: number) =>
    sideways
      ? box.left + share(value, scale) * (box.right - box.left)
      : box.bottom - share(value, scale) * (box.bottom - box.top)
  // Of the numbers below, only as many as have room beside each other.
  const everyLow = Math.ceil(((widestLow + 6) * (lowest.length - 1)) / (box.right - box.left))
  for (const [nth, step] of steps.entries()) {
    const at = along(step),
      stroke = step === 0 ? axis : grid
    marks.push(sideways ? line(at, box.top, at, box.bottom, stroke) : line(box.left, at, box.right, at, stroke))
    if (sideways && nth % everyLow !== 0) continue
    marks.push(
      sideways
        ? text(at, box.bottom + 16, says(step), { 'text-anchor': 'middle', fill: soft })
        : text(box.left - 6, at + 4, says(step), { 'text-anchor': 'end', fill: soft }),
    )
  }
  const alongRight = (value: number) =>
    right === undefined ? 0 : box.bottom - share(value, right) * (box.bottom - box.top)
  for (const step of rightSteps) marks.push(text(box.right + 6, alongRight(step) + 4, rightText(step), { fill: soft }))
  const numbers = plot.numbers === true ? new Numbers(pen, box) : undefined
  if (isScatter) {
    const acrossAt = (value: number) => box.left + share(value, wide) * (box.right - box.left)
    for (const [nth, step] of wideSteps.entries()) {
      marks.push(line(acrossAt(step), box.top, acrossAt(step), box.bottom, step === wide.from ? axis : grid))
      if (nth % everyLow === 0)
        marks.push(text(acrossAt(step), box.bottom + 16, saysX(step), { 'text-anchor': 'middle', fill: soft }))
    }
    const largest = Math.max(1e-300, ...(bubbles?.sizes ?? []).map((size) => size ?? 0)),
      widestBubble = Math.min(34, (box.right - box.left) / 9, (box.bottom - box.top) / 6)
    const points = series.flatMap(({ name, values, colour }, index) =>
      values.flatMap((value, at) => {
        const x = across[at],
          size = bubbles?.sizes[at]
        if (value === undefined || x === undefined || !isDrawn(at)) return []
        // The area stands for the number, and not the width.
        const half = size === undefined ? 9 : Math.max(2.5, Math.sqrt(size / largest) * widestBubble)
        return [{ index, name, colour, x, value, size, half }]
      }),
    )
    // Small bubbles lie on large ones, or they would be hidden.
    for (const { index, name, colour, x, value, size, half } of points.toSorted((a, b) => b.half - a.half)) {
      const [left, y] = [acrossAt(x), along(value)]
      marks.push(
        size === undefined
          ? point(left, y, index, colour, base)
          : {
              tag: 'circle',
              at: { cx: left, cy: y, r: half, fill: colour, 'fill-opacity': 0.55, stroke: colour, 'stroke-width': 1.5 },
            },
      )
      spots.push({
        ...{ x: left - half, y: y - half, width: 2 * half, height: 2 * half },
        says: `${labelsName} ${numberText(x)}, ${name} ${exact(value)}${size === undefined ? '' : `, ${bubbles?.name} ${numberText(size)}`}`,
      })
    }
    for (const { x, value, size, half } of points)
      if (size === undefined) numbers?.write(acrossAt(x), along(value) - 9, written(value))
      else {
        const number = numberText(size),
          isInside = widthOf(number, 11) < 2 * half - 2
        numbers?.write(acrossAt(x), along(value) + (isInside ? 4 : -half - 4), number)
      }
    return
  }

  const room = (sideways ? box.bottom - box.top : box.right - box.left) / labels.length,
    middleOf = (at: number) => (sideways ? box.top : box.left) + room * (at + 0.5),
    longest = Math.max(...labels.map((one) => widthOf(one, 12)))
  const every = Math.max(1, Math.ceil((sideways ? 15 : Math.min(longest + 8, 64)) / room))
  for (const [at, name] of labels.entries()) {
    if (at % every !== 0) continue
    marks.push(
      sideways
        ? text(box.left - 6, middleOf(at) + 4, fitted(name, names), { 'text-anchor': 'end' })
        : text(middleOf(at), box.bottom + 16, fitted(name, room * every - 6), { 'text-anchor': 'middle' }),
    )
  }
  if (kind === 'column' || kind === 'bar') {
    const abreast = plot.stack === undefined ? onLeft.length : 1,
      between = abreast > 1 ? Math.min(2, room * 0.05) : 0,
      thick = Math.min(40, (room * 0.7 - between * (abreast - 1)) / abreast),
      group = thick * abreast + between * (abreast - 1)
    for (const [index, one] of series.entries())
      for (const [at, value] of one.values.entries()) {
        const band = one.isLine ? undefined : bands[index]?.[at],
          { colour } = one
        if (value === undefined || band === undefined) continue
        const side = middleOf(at) - group / 2 + (abreast === 1 ? 0 : onLeft.indexOf(one) * (thick + between)),
          [from, to] = [along(band.from), along(band.to)],
          start = Math.min(from, to),
          size = Math.abs(to - from)
        const bar = sideways
          ? { x: start, y: side, width: size, height: thick }
          : { x: side, y: start, width: thick, height: size }
        // A thin gap keeps the parts of a stack apart for those who do not see their colours apart.
        const gap = plot.stack === undefined || size < 3 ? {} : { stroke: base, 'stroke-width': 1 }
        marks.push({ tag: 'rect', at: { ...bar, fill: colour, ...gap } })
        spots.push({
          ...(sideways ? { ...bar, x: start - 4, width: size + 8 } : { ...bar, y: start - 4, height: size + 8 }),
          says: pointed(index, at, value),
        })
        // One series has room for its numbers. With more of them the reader points at a bar.
        const number = written(value)
        if (numbers !== undefined) {
          const long = widthOf(number, 11),
            half = side + thick / 2
          if (plot.stack !== undefined) {
            if (sideways ? size >= long + 4 && thick >= 12 : size >= 14 && room >= long + 2)
              numbers.write(
                ...((sideways ? [(from + to) / 2, half + 4] : [half, (from + to) / 2 + 4]) as [number, number]),
                number,
                'middle',
                thick >= long || sideways ? lettersOn(colour, look.ink) : undefined,
              )
          } else if (sideways) numbers.write(to + (value < 0 ? -4 : 4), half + 4, number, value < 0 ? 'end' : 'start')
          else numbers.write(half, to + (value < 0 ? 13 : -4), number)
          continue
        }
        if (
          plot.numbers === false ||
          single === undefined ||
          isShares ||
          (sideways ? room < 14 : widthOf(number, 11) > room - 4)
        )
          continue
        const isUp = value >= 0
        // Below zero the number may run into the names of the axis.
        if (!isUp && (sideways ? along(value) - widthOf(number, 11) - 6 < box.left : along(value) + 16 > box.bottom))
          continue
        marks.push(
          sideways
            ? text(along(value) + (isUp ? 4 : -4), middleOf(at) + 4, number, {
                'font-size': 11,
                'text-anchor': isUp ? 'start' : 'end',
              })
            : text(middleOf(at), along(value) + (isUp ? -4 : 13), number, { 'font-size': 11, 'text-anchor': 'middle' }),
        )
      }
  }
  const said: { readonly x: number; readonly y: number; readonly says: string }[] = [],
    // Over the layers of a stack, or each one would cover the points of the one below.
    above: Mark[] = [],
    over = plot.stack === undefined ? marks : above,
    many = labels.length > 60,
    isAxisRight = kind === 'column'
  for (const [index, { values, colour, isLine }] of series.entries()) {
    if (kind === 'bar' || (isAxisRight && !isLine)) continue
    const upAt = isAxisRight ? alongRight : along
    const parts: { readonly x: number; readonly y: number; readonly under: number }[][] = [[]]
    for (const [at, value] of values.entries()) {
      const band = bands[index]?.[at]
      if (band === undefined) parts.push([])
      else {
        const here = { x: middleOf(at), y: upAt(band.to), under: upAt(band.from) }
        parts.at(-1)?.push(here)
        if (value === undefined) continue
        spots.push({
          x: here.x - Math.max(6, room / 2),
          y: here.y - 9,
          width: Math.max(12, room),
          height: 18,
          says: pointed(index, at, value),
        })
        said.push({ x: here.x, y: here.y - 8, says: isAxisRight ? rightText(value) : written(value) })
      }
    }
    for (const part of parts) {
      const first = part[0],
        last = part.at(-1)
      if (first === undefined || last === undefined) continue
      const points = part.map(({ x, y }) => `${x},${y}`).join(' ')
      if (kind === 'area' && part.length > 1)
        marks.push({
          tag: 'path',
          at: {
            d: `M${first.x} ${first.under}${part.map(({ x, y }) => `L${x} ${y}`).join('')}${
              plot.stack === undefined
                ? `L${last.x} ${last.under}`
                : part
                    .toReversed()
                    .map(({ x, under }) => `L${x} ${under}`)
                    .join('')
            }Z`,
            fill: colour,
            'fill-opacity': plot.stack === undefined ? 0.14 : 0.5,
          },
        })
      if (part.length > 1)
        over.push({
          tag: 'polyline',
          at: { points, fill: 'none', stroke: colour, 'stroke-width': 2, 'stroke-linejoin': 'round' },
        })
      // A lone value between two gaps has no line, so it always gets a point.
      if (!many || part.length === 1) for (const { x, y } of part) over.push(point(x, y, index, colour, base, 3.5))
    }
  }
  marks.push(...above)
  for (const { x, y, says } of said) numbers?.write(x, y, says, 'middle', undefined, isAxisRight)
  if (ends === 0) return
  const places = series
    .flatMap(({ name, values }, index) => {
      const at = values.findLastIndex((value) => value !== undefined),
        band = bands[index]?.[at]
      // In a stack the name stands beside the middle of its layer.
      return band === undefined
        ? []
        : [{ name, x: middleOf(at), y: along(plot.stack === undefined ? band.to : (band.from + band.to) / 2) }]
    })
    .sort((a, b) => a.y - b.y)
  if (places.every(({ y }, index) => index === 0 || y - (places[index - 1]?.y ?? 0) >= 13))
    for (const { name, x, y } of places) marks.push(text(x + 8, y + 4, fitted(name, box.right + ends - x - 8)))
}
/** The room for the names at the ends of a few lines. Many lines have only the legend. */
const endLabels = (series: readonly Series[]): number =>
  series.length < 2 || series.length > 4
    ? 0
    : Math.min(90, Math.max(...series.map(({ name }) => widthOf(name, 12))) + 8)

interface Slice {
  /** The rest of many small ones has no row. */
  readonly row?: string
  readonly name: string
  readonly value: number
  readonly colour: string
}
/** The slices of a round chart in their order, each with the colour that it has on the board. */
export function slicesOf(source: Matrix, plot: Plot, look: Palette): readonly Slice[] {
  const table = shownTable(source),
    column = seriesOf(plot).find((id) => table.columns.some((one) => one.id === id)),
    numbers = table.columns.findIndex(({ id }) => id === column),
    names = table.columns.findIndex(({ id }) => id === plot.labels)
  const all = table.rows.flatMap(({ id, cells }, at) => {
    const value = cells[numbers]
    if (typeof value !== 'number' || value <= 0) return []
    return [
      { row: id, name: (names < 0 ? String(at + 1) : String(readDown(table, at, names) ?? '')) || 'No name', value },
    ]
  })
  const most = seriesColours.length,
    smallest = all.toSorted((a, b) => b.value - a.value)[most - 2]?.value ?? 0,
    kept = all.length <= most ? all : all.filter(({ value }) => value >= smallest).slice(0, most - 1),
    others = all.filter((one) => !kept.includes(one))
  const slices = kept.map((one, index) => ({
    ...one,
    colour: plot.slices?.find(({ row }) => row === one.row)?.colour ?? seriesAt(look, index),
  }))
  if (others.length === 0) return slices
  const value = others.reduce((sum, one) => sum + one.value, 0)
  return [...slices, { name: `${others.length} others`, value, colour: seriesAt(look, slices.length) }]
}
function drawSlices({ marks, spots, text, look: palette }: Pen, plot: Plot, slices: readonly Slice[], box: Box): void {
  const { soft, base } = palette,
    total = slices.reduce((sum, { value }) => sum + value, 0)
  const width = box.right - box.left,
    height = box.bottom - box.top
  if (total <= 0) {
    marks.push(
      text(box.left + width / 2, box.top + height / 2, 'There is nothing above zero to show', {
        'text-anchor': 'middle',
        fill: soft,
      }),
    )
    return
  }
  const hasLegend = plot.legend !== false,
    isBeside = width >= height * 1.25,
    list = hasLegend && !isBeside ? Math.min(height / 2, slices.length * 18 + 8) : 0
  const radius = Math.max(0, Math.min(isBeside && hasLegend ? width * 0.5 : width, height - list) / 2 - 4)
  if (radius < 12) return
  const [cx, cy] = [
      isBeside && hasLegend ? box.left + radius + 4 : box.left + width / 2,
      box.top + (height - list) / 2,
    ],
    hole = plot.kind === 'doughnut' ? radius * 0.58 : 0
  const short = isShort([total], plot),
    says = (value: number) => numberText(value, plot, short)
  const percent = (value: number) => {
    const share = (value / total) * 100
    return share < 1 ? '<1%' : `${Math.round(share)}%`
  }
  const at = (turn: number, from: number) =>
    `${cx + from * Math.sin(turn * 2 * Math.PI)} ${cy - from * Math.cos(turn * 2 * Math.PI)}`
  /** The rim of a slice in curves of at most a quarter, because files for other programs have no arcs. */
  const around = (from: number, to: number): string => {
    const count = Math.ceil((to - from) * 4 - 1e-9),
      step = (to - from) / count,
      // How far out the handles of a curve lie, and how far on.
      reach = (4 / 3) * Math.tan((step * Math.PI) / 2),
      out = radius * Math.hypot(1, reach),
      on = Math.atan(reach) / (2 * Math.PI)
    return Array.from({ length: count }, (_, index) => {
      const start = from + index * step,
        end = start + step
      return `C${at(start + on, out)} ${at(end - on, out)} ${at(end, radius)}`
    }).join('')
  }
  let turn = 0
  for (const { name, value, colour } of slices) {
    const share = value / total,
      end = turn + share,
      half = turn + share / 2
    const look = { fill: colour, stroke: base, 'stroke-width': 2 }
    if (slices.length === 1) marks.push({ tag: 'circle', at: { cx, cy, r: radius, ...look } })
    else
      marks.push({
        tag: 'path',
        at: { d: `M${cx} ${cy}L${at(turn, radius)}${around(turn, end)}Z`, ...look },
      })
    const center = (hole + radius) / 2 + (hole === 0 ? radius * 0.14 : 0),
      [x, y] = [cx + center * Math.sin(half * 2 * Math.PI), cy - center * Math.cos(half * 2 * Math.PI)]
    const inside = plot.numbers === true ? says(value) : percent(value)
    if (plot.numbers !== false && share >= 0.07 && radius >= 40 && slices.length > 1)
      marks.push(
        text(x, y + 4, inside, {
          'text-anchor': 'middle',
          fill: isDeep(look.fill) ? '#ffffff' : '#0b0b0b',
        }),
      )
    spots.push({
      x: x - 14,
      y: y - 12,
      width: 28,
      height: 24,
      says: `${name} ${numberText(value, { ...plot, format: plot.format === 'percent' ? 'percent' : 'full' })}, ${percent(value)}`,
    })
    turn = end
  }
  if (hole > 0) {
    marks.push({ tag: 'circle', at: { cx, cy, r: hole, fill: base } })
    if (hole >= 26)
      marks.push(
        text(cx, cy + 2, fitted(says(total), hole * 1.7, 16, true), {
          'text-anchor': 'middle',
          'font-size': 16,
          'font-weight': 'bold',
        }),
        text(cx, cy + 17, 'Total', { 'text-anchor': 'middle', 'font-size': 11, fill: soft }),
      )
  }
  if (!hasLegend) return
  const x = isBeside ? cx + radius + 24 : box.left,
    room = box.right - x,
    first = isBeside ? Math.max(box.top + 4, cy - (slices.length * 20) / 2) : box.bottom - list + 6,
    apart = isBeside ? 20 : 18
  for (const [index, { name, value, colour }] of slices.entries()) {
    const y = first + index * apart
    if (y + 10 > box.bottom) break
    const number = `${says(value)} · ${percent(value)}`,
      long = widthOf(number, 12)
    marks.push(swatch(x, y, colour), text(x + 16, y + 9, fitted(name, Math.max(30, room - 24 - long))))
    if (room - 24 - long >= 30) marks.push(text(box.right, y + 9, number, { 'text-anchor': 'end', fill: soft }))
  }
}
