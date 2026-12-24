import { mixed } from '../model/contrast.ts'
import type { Plot } from '../model/matrix.ts'
import { type Box, Numbers, type Pen, point, type Series } from './chart-parts.ts'
import { fitted, widthOf } from './measure.ts'
import { isShort, numberText } from './number-text.ts'
import { lettersOn } from './palette.ts'
import { scaleFor, stepsOf } from './scale.ts'

const exactly = (value: number, plot: Plot): string =>
  numberText(value, { ...plot, format: plot.format === 'percent' ? 'percent' : 'full' })
const inTheMiddle = ({ marks, text, look: { soft } }: Pen, box: Box, says: string): void => {
  marks.push(
    text((box.left + box.right) / 2, (box.top + box.bottom) / 2, fitted(says, box.right - box.left), {
      'text-anchor': 'middle',
      fill: soft,
    }),
  )
}

/** Each name is a spoke, and each series goes around them. */
export function drawRadar(pen: Pen, plot: Plot, labels: readonly string[], series: readonly Series[], box: Box): void {
  const { marks, spots, text, line, look } = pen,
    { soft, base } = look,
    // Quieter than the grid of other charts, because the series lie on it from all sides.
    web = mixed(soft, 0.3, base),
    around = labels.length
  if (around < 3) {
    inTheMiddle(pen, box, 'A radar chart needs at least three rows')
    return
  }
  const scale = scaleFor(series.flatMap(({ values }) => values.filter((value) => value !== undefined))),
    steps = stepsOf(scale),
    short = isShort(steps, plot),
    says = (value: number) => numberText(value, plot, short)
  const [cx, cy] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2 + 8],
    aside = Math.min(90, Math.max(...labels.map((one) => widthOf(one, 12)))),
    radius = Math.min((box.right - box.left) / 2 - aside - 8, (box.bottom - box.top) / 2 - 20)
  if (radius < 20) return
  const turnOf = (at: number) => (at / around) * 2 * Math.PI,
    out = (value: number) => ((value - scale.from) / (scale.to - scale.from)) * radius
  const place = (at: number, far: number) => ({
    x: cx + far * Math.sin(turnOf(at)),
    y: cy - far * Math.cos(turnOf(at)),
  })
  const ring = (far: number) =>
    `M${labels
      .map((_, at) => {
        const { x, y } = place(at, far)
        return `${x} ${y}`
      })
      .join('L')}Z`
  for (const step of steps)
    if (out(step) > 0)
      marks.push({ tag: 'path', at: { d: ring(out(step)), fill: 'none', stroke: step === 0 ? soft : web } })
  for (const [at, name] of labels.entries()) {
    const end = place(at, radius),
      { x, y } = place(at, radius + 8),
      isMiddle = Math.abs(x - cx) < 6
    marks.push(line(cx, cy, end.x, end.y, web))
    if (around <= 24)
      marks.push(
        text(x, y + (isMiddle ? (y < cy ? -6 : 8) : 4), fitted(name, isMiddle ? 2 * aside : aside), {
          'text-anchor': isMiddle ? 'middle' : x > cx ? 'start' : 'end',
        }),
      )
  }
  const numbers = plot.numbers === true ? new Numbers(pen, box) : undefined
  for (const [index, { name, values, colour }] of series.entries()) {
    const points = values.flatMap((value, at) => (value === undefined ? [] : [{ ...place(at, out(value)), value, at }]))
    // Across a gap there is no line. It would say that there is a value.
    const isWhole = points.length === around
    if (isWhole)
      marks.push({
        tag: 'path',
        at: {
          d: `M${points.map(({ x, y }) => `${x} ${y}`).join('L')}Z`,
          ...{ fill: colour, 'fill-opacity': 0.12, stroke: colour, 'stroke-width': 2, 'stroke-linejoin': 'round' },
        },
      })
    else
      for (const { x, y, at } of points) {
        const next = points.find((one) => one.at === (at + 1) % around)
        if (next !== undefined)
          marks.push({ tag: 'line', at: { x1: x, y1: y, x2: next.x, y2: next.y, stroke: colour, 'stroke-width': 2 } })
      }
    for (const { x, y, value, at } of points) {
      marks.push(point(x, y, index, colour, base, 3.5))
      spots.push({
        ...{ x: x - 9, y: y - 9, width: 18, height: 18 },
        says: `${labels[at]}, ${name} ${exactly(value, plot)}`,
      })
      numbers?.write(x, y - 7, says(value))
    }
  }
  // Over the lines of the series, or nobody could read them.
  for (const step of steps)
    if (plot.numbers !== true && out(step) > 0)
      marks.push(text(cx + 4, cy - out(step) - 2, says(step), { 'font-size': 10, fill: soft }))
}

/** One bar under the other, as wide as the number, with how much is left of the first. */
export function drawFunnel(
  pen: Pen,
  plot: Plot,
  labels: readonly string[],
  series: Series | undefined,
  box: Box,
): void {
  const { marks, spots, text, look } = pen
  const all = (series?.values ?? []).flatMap((value, at) =>
      value === undefined || value < 0 ? [] : [{ name: labels[at] ?? '', value }],
    ),
    most = Math.max(...all.map(({ value }) => value))
  if (series === undefined || !(most > 0)) {
    inTheMiddle(pen, box, 'There is nothing above zero to show')
    return
  }
  const first = all[0]?.value ?? 0,
    short = isShort([most], plot),
    room = (box.bottom - box.top) / all.length,
    high = Math.min(56, room * 0.72)
  if (high < 8) {
    inTheMiddle(pen, box, 'There are too many rows for this height. Make the chart higher')
    return
  }
  const names = Math.min(140, (box.right - box.left) * 0.32, Math.max(...all.map(({ name }) => widthOf(name, 12)))),
    [left, right] = [box.left + names + 10, box.right - 40],
    middle = (left + right) / 2
  const half = (value: number) => ((right - left) / 2) * (value / most)
  for (const [at, { name, value }] of all.entries()) {
    const y = box.top + room * at + (room - high) / 2,
      next = all[at + 1],
      kept = first > 0 ? `${Math.round((value / first) * 100)}%` : ''
    if (next !== undefined)
      marks.push({
        tag: 'path',
        at: {
          d: `M${middle - half(value)} ${y + high}L${middle + half(value)} ${y + high}L${middle + half(next.value)} ${y + room}L${middle - half(next.value)} ${y + room}Z`,
          ...{ fill: series.colour, 'fill-opacity': 0.18 },
        },
      })
    marks.push(
      {
        tag: 'rect',
        at: { x: middle - half(value), y, width: Math.max(1, 2 * half(value)), height: high, fill: series.colour },
      },
      text(left - 10, y + high / 2 + 4, fitted(name, names), { 'text-anchor': 'end' }),
      text(box.right, y + high / 2 + 4, kept, { 'text-anchor': 'end', fill: look.soft }),
    )
    const number = numberText(value, plot, short),
      isInside = widthOf(number, 12) + 8 < 2 * half(value)
    if (plot.numbers !== false)
      marks.push(
        isInside
          ? text(middle, y + high / 2 + 4, number, {
              'text-anchor': 'middle',
              fill: lettersOn(series.colour, look.ink),
            })
          : text(middle + half(value) + 4, y + high / 2 + 4, number),
      )
    spots.push({
      ...{ x: left, y, width: right - left, height: high },
      says: `${name}, ${series.name} ${exactly(value, plot)}${kept === '' || at === 0 ? '' : ` (${kept} of the first)`}`,
    })
  }
}

/** Changes that start where the one before ended. The total stands on zero. */
export function drawWaterfall(
  pen: Pen,
  plot: Plot,
  labels: readonly string[],
  series: Series | undefined,
  outer: Box,
  /** Whether the last row of the table is the total already. */
  hasTotal: boolean,
): void {
  if (series === undefined) return
  const { marks, spots, text, line, look } = pen,
    { soft, axis, grid } = look,
    given = series.values.flatMap((value, at) => (value === undefined ? [] : [{ name: labels[at] ?? '', value }])),
    changes = hasTotal && given.length > 1 ? given.slice(0, -1) : given
  let sum = 0
  const steps: { readonly name: string; readonly from: number; readonly to: number; readonly isTotal: boolean }[] =
    changes.map(({ name, value }) => {
      const from = sum
      sum += value
      return { name, from, to: sum, isTotal: false }
    })
  const last = hasTotal && given.length > 1 ? given.at(-1) : undefined
  steps.push({ name: last?.name ?? 'Total', from: 0, to: last?.value ?? sum, isTotal: true })
  const down = look.series.find((colour) => colour !== series.colour) ?? axis,
    total = look.soft
  const scale = scaleFor(steps.map(({ to }) => to)),
    ticks = stepsOf(scale),
    short = isShort(ticks, plot),
    says = (value: number) => numberText(value, plot, short)
  let top = outer.top
  if (plot.legend !== false) {
    let x = outer.left
    for (const [name, colour] of [
      ['Up', series.colour],
      ['Down', down],
      ['Total', total],
    ] as const) {
      marks.push(
        { tag: 'rect', at: { x, y: top - 2, width: 10, height: 10, rx: 2, fill: colour } },
        text(x + 16, top + 7, name),
      )
      x += 30 + widthOf(name, 12)
    }
    top += 22
  }
  const beside = plot.yTitle ?? series.name,
    below = plot.xTitle ?? ''
  const box = {
    left: outer.left + Math.max(...ticks.map((tick) => widthOf(says(tick), 12))) + 8 + (beside === '' ? 0 : 18),
    top: top + 14,
    right: outer.right,
    bottom: outer.bottom - 18 - (below === '' ? 0 : 18),
  }
  if (box.right - box.left < 24 || box.bottom - box.top < 24) return
  const along = (value: number) =>
    box.bottom - ((value - scale.from) / (scale.to - scale.from)) * (box.bottom - box.top)
  for (const tick of ticks)
    marks.push(
      line(box.left, along(tick), box.right, along(tick), tick === 0 ? axis : grid),
      text(box.left - 6, along(tick) + 4, says(tick), { 'text-anchor': 'end', fill: soft }),
    )
  if (beside !== '') {
    const [x, y] = [outer.left + 8, (box.top + box.bottom) / 2]
    marks.push(
      text(x, y, fitted(beside, box.bottom - box.top), {
        ...{ 'text-anchor': 'middle', fill: soft, transform: `rotate(-90 ${x} ${y})` },
      }),
    )
  }
  if (below !== '')
    marks.push(
      text((box.left + box.right) / 2, outer.bottom - 2, fitted(below, box.right - box.left), {
        ...{ 'text-anchor': 'middle', fill: soft },
      }),
    )
  const room = (box.right - box.left) / steps.length,
    thick = Math.min(56, room * 0.7),
    longest = Math.max(...steps.map(({ name }) => widthOf(name, 12))),
    every = Math.max(1, Math.ceil(Math.min(longest + 8, 64) / room)),
    numbers = plot.numbers === false ? undefined : new Numbers(pen, box)
  for (const [at, { name, from, to, isTotal }] of steps.entries()) {
    const x = box.left + room * (at + 0.5),
      change = to - from,
      [high, low] = [Math.min(along(from), along(to)), Math.max(along(from), along(to))],
      sign = !isTotal && change > 0 ? '+' : ''
    marks.push({
      tag: 'rect',
      at: {
        ...{ x: x - thick / 2, y: high, width: thick, height: Math.max(1, low - high) },
        fill: isTotal ? total : change < 0 ? down : series.colour,
      },
    })
    // Where the next one starts.
    if (at < steps.length - 1) marks.push(line(x + thick / 2, along(to), x + room - thick / 2, along(to), axis))
    if (at % every === 0 || isTotal)
      marks.push(text(x, box.bottom + 16, fitted(name, room * every - 6), { 'text-anchor': 'middle' }))
    numbers?.write(x, change < 0 && !isTotal ? low + 12 : high - 4, `${sign}${says(change)}`)
    spots.push({
      ...{ x: x - thick / 2, y: high - 4, width: thick, height: low - high + 8 },
      says: isTotal
        ? `${name} ${exactly(to, plot)}`
        : `${name}, ${series.name} ${sign}${exactly(change, plot)}, ${exactly(to, plot)} so far`,
    })
  }
}
