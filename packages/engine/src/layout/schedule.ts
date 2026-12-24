import { ordinal } from '../model/calendar.ts'
import type { Frame } from '../model/frame.ts'
import { dateText, type Mark } from './mark.ts'
import { fitted, widthOf } from './measure.ts'
import { paletteOf, pensOf } from './palette.ts'

type Plan = NonNullable<Frame['calendar']>
const top = 54,
  row = 28,
  thick = 22,
  edge = 12
export interface Bar {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}
const lanesOf = (plan: Plan) => [...new Set(plan.tasks.map((task) => task.lane))].sort((a, b) => a - b)
export const scheduleHeight = (plan: Plan): number => top + lanesOf(plan).length * row + 18

/** Where each task is drawn, for the drawing itself and for dragging it. */
export function scheduleLayout(width: number, plan: Plan) {
  const first = Math.min(...plan.tasks.map((task) => ordinal(task.start))),
    last = Math.max(...plan.tasks.map((task) => ordinal(task.end))),
    day = Math.max(1, width - 2 * edge) / (last - first + 1),
    lanes = lanesOf(plan)
  const bars: readonly Bar[] = plan.tasks.map((task) => ({
    id: task.id,
    x: edge + (ordinal(task.start) - first) * day,
    y: top + lanes.indexOf(task.lane) * row,
    width: (ordinal(task.end) - ordinal(task.start) + 1) * day,
    height: thick,
  }))
  return { first, last, day, bars, bottom: top + lanes.length * row }
}
const dayAt = (at: number): string => new Date(at * 86_400_000).toISOString().slice(0, 10)

/** The days to write above a schedule: some days, Mondays or the first of some months, as many as there is room for. */
function ticks(first: number, last: number, day: number): readonly number[] {
  const every = [1, 2, 7, 14].find((days) => days * day >= 52)
  if (every !== undefined) {
    // Day 4 was a Monday.
    const start = every < 7 ? first : first + ((((4 - first) % every) + every) % every)
    return Array.from({ length: Math.floor((last - start) / every) + 1 }, (_, index) => start + index * every)
  }
  const months = [1, 2, 3, 6, 12, 24, 60, 120, 240, 600, 1200].find((count) => count * 30 * day >= 78) ?? 6000
  const [year = 0, month = 1] = dayAt(first).split('-').map(Number)
  const found: number[] = []
  for (let at = Math.ceil((year * 12 + month) / months) * months; found.length < 60; at += months) {
    const start = ordinal(
      `${String(Math.floor(at / 12)).padStart(4, '0')}-${String((at % 12) + 1).padStart(2, '0')}-01`,
    )
    if (start > last || Number.isNaN(start)) break
    found.push(start)
  }
  return found
}

export function scheduleMarks(
  { label, width, style }: Pick<Frame, 'label' | 'style'> & { readonly width: number },
  plan: Plan,
  today: string,
): readonly Mark[] {
  const look = paletteOf(style),
    { soft, rule, grid } = look,
    { text, line, heading } = pensOf(look)
  const { first, last, day, bars, bottom } = scheduleLayout(width, plan),
    byId = new Map(bars.map((bar) => [bar.id, bar]))
  const at = (one: number) => edge + (one - first) * day
  const marks: Mark[] = [heading(fitted(label, width - 24, 14, true))]
  const written = ticks(first, last, day),
    withYear = (written[1] ?? first + 1) - (written[0] ?? first) > 14
  let free = 0
  for (const one of written.length === 0 ? [first] : written) {
    const says = dateText(dayAt(one), withYear || written.length < 2),
      long = widthOf(says, 11)
    marks.push(line(at(one), top - 4, at(one), bottom, grid))
    if (at(one) + 2 < free || at(one) + 2 + long > width) continue
    marks.push(text(at(one) + 2, 44, says, { 'font-size': 11, fill: soft }))
    free = at(one) + long + 8
  }
  marks.push(line(edge, top - 4, width - edge, top - 4, rule))
  for (const { from, to } of plan.links) {
    const [a, b] = [byId.get(from), byId.get(to)]
    if (a === undefined || b === undefined) continue
    const [x1, y1, x2, y2] = [a.x + a.width, a.y + a.height / 2, b.x, b.y + b.height / 2]
    const isSame = y1 === y2,
      turn = y2 > y1 ? a.y + a.height + (row - thick) / 2 : a.y - (row - thick) / 2
    const path =
      isSame && x2 >= x1
        ? `M${x1} ${y1}H${x2 - 5}`
        : x2 - x1 >= 16
          ? `M${x1} ${y1}H${x1 + 8}V${y2}H${x2 - 5}`
          : `M${x1} ${y1}h5V${turn}H${x2 - 10}V${y2}H${x2 - 5}`
    marks.push(
      { tag: 'path', at: { d: path, fill: 'none', stroke: soft, 'stroke-width': 1.5, 'stroke-linejoin': 'round' } },
      { tag: 'path', at: { d: `M${x2 - 7} ${y2 - 4}L${x2} ${y2}L${x2 - 7} ${y2 + 4}Z`, fill: soft } },
    )
  }
  for (const task of plan.tasks) {
    const bar = byId.get(task.id)
    if (bar === undefined) continue
    const { x, y, width: long, height } = bar
    marks.push(
      { tag: 'rect', at: { x, y, width: long, height, rx: 4, ...look.bar } },
      text(x + 6, y + 15, fitted(task.label, Math.max(long, width - 12 - x) - 12)),
    )
  }
  const now = ordinal(today)
  if (now >= first && now <= last) {
    const x = at(now) + day / 2
    marks.push(
      { tag: 'line', at: { x1: x, y1: top - 4, x2: x, y2: bottom + 2, stroke: '#c4320a', 'stroke-width': 1.5 } },
      text(Math.max(30, Math.min(width - 30, x)), bottom + 13, 'Today', {
        'font-size': 11,
        'font-weight': 'bold',
        fill: '#a62807',
        'text-anchor': 'middle',
      }),
    )
  }
  return marks
}
