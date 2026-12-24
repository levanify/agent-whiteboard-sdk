import { ordinal } from '../model/calendar.ts'
import type { Frame } from '../model/frame.ts'
import { headingHeight } from './matrix.ts'

/** One SVG element, so the editor and the SVG export draw the same thing. */
export interface Mark {
  readonly tag: 'rect' | 'line' | 'circle' | 'polyline' | 'text'
  readonly at: Readonly<Record<string, string | number>>
  readonly text?: string
}
type Content = Pick<Frame, 'label' | 'width' | 'height' | 'matrix' | 'calendar'>
type Table = NonNullable<Frame['matrix']>

const ink = '#192738',
  soft = '#5b6b7d',
  rule = '#d5dce4',
  accent = '#2f6fde'

const text = (x: number, y: number, says: string, more: Mark['at'] = {}): Mark => ({
  tag: 'text',
  at: { x, y, 'font-family': 'Arial', 'font-size': 12, fill: ink, ...more },
  text: says,
})
const line = (x1: number, y1: number, x2: number, y2: number, stroke = rule): Mark => ({
  tag: 'line',
  at: { x1, y1, x2, y2, stroke },
})
/** About as many letters of 12 pixels as fit. The frame clips what is still too long. */
function fitted(says: string, width: number): string {
  const most = Math.max(1, Math.floor(width / 6.4))
  return says.length <= most ? says : `${says.slice(0, most - 1)}…`
}
const shown = (value: string | number | null | undefined): string =>
  value === null || value === undefined ? '' : String(value)

function tableMarks({ columns, rows }: Table): readonly Mark[] {
  const across = columns.reduce((sum, column) => sum + column.width, 0)
  const marks: Mark[] = [{ tag: 'rect', at: { x: 0, y: 0, width: across, height: headingHeight, fill: '#eef2f7' } }]
  let x = 0
  const starts = columns.map((column) => {
    const start = x
    marks.push(
      text(start + 8, headingHeight / 2 + 4, fitted(column.label, column.width - 16), { 'font-weight': 'bold' }),
    )
    x += column.width
    return start
  })
  let y = headingHeight
  for (const row of rows) {
    marks.push(line(0, y, across, y))
    for (const [index, value] of row.cells.entries()) {
      const width = columns[index]?.width ?? 0,
        left = starts[index] ?? 0,
        baseline = y + row.height / 2 + 4
      marks.push(
        typeof value === 'number'
          ? text(left + width - 8, baseline, fitted(shown(value), width - 16), { 'text-anchor': 'end' })
          : text(left + 8, baseline, fitted(shown(value), width - 16)),
      )
    }
    y += row.height
  }
  marks.push(line(0, y, across, y))
  for (const left of [...starts.slice(1), across]) marks.push(line(left, 0, left, y))
  return marks
}

/** Round steps of 1, 2 or 5 times a power of ten that cover the values and zero. */
export function scaleFor(values: readonly number[]): {
  readonly from: number
  readonly to: number
  readonly step: number
} {
  const low = Math.min(0, ...values),
    high = Math.max(0, ...values)
  if (low === high) return { from: 0, to: 1, step: 1 }
  const rough = (high - low) / 4,
    power = 10 ** Math.floor(Math.log10(rough))
  const step = ([1, 2, 5, 10].find((n) => n * power >= rough) ?? 10) * power
  return { from: Math.floor(low / step) * step, to: Math.ceil(high / step) * step, step }
}

function chartMarks(
  { label, width, height }: Content,
  table: Table,
  plot: NonNullable<Table['plot']>,
): readonly Mark[] {
  const names = table.columns.findIndex((column) => column.id === plot.labels),
    measure = table.columns.findIndex((column) => column.id === plot.values)
  const points = table.rows.map((row) => {
    const value = row.cells[measure]
    return { name: shown(row.cells[names]), value: typeof value === 'number' ? value : undefined }
  })
  const scale = scaleFor(points.flatMap((point) => (point.value === undefined ? [] : [point.value])))
  const sideways = plot.kind === 'bar'
  const box = { left: sideways ? 88 : 48, top: 36, right: width - 16, bottom: height - 30 }
  const marks: Mark[] = [text(12, 22, fitted(label, width - 24), { 'font-size': 14, 'font-weight': 'bold' })]
  if (box.right <= box.left || box.bottom <= box.top) return marks
  const along = (value: number): number => {
    const share = (value - scale.from) / (scale.to - scale.from)
    return sideways ? box.left + share * (box.right - box.left) : box.bottom - share * (box.bottom - box.top)
  }
  const steps = Math.round((scale.to - scale.from) / scale.step)
  for (let index = 0; index <= steps; index++) {
    const value = Number((scale.from + index * scale.step).toPrecision(12)),
      at = along(value)
    marks.push(
      sideways ? line(at, box.top, at, box.bottom) : line(box.left, at, box.right, at),
      sideways
        ? text(at, box.bottom + 18, String(value), { 'text-anchor': 'middle', fill: soft })
        : text(box.left - 6, at + 4, String(value), { 'text-anchor': 'end', fill: soft }),
    )
  }
  const room = (sideways ? box.bottom - box.top : box.right - box.left) / points.length,
    zero = along(0)
  const corners: string[] = []
  const segments: string[][] = [corners]
  for (const [index, { name, value }] of points.entries()) {
    const middle = (sideways ? box.top : box.left) + room * (index + 0.5)
    marks.push(
      sideways
        ? text(box.left - 6, middle + 4, fitted(name, box.left - 12), { 'text-anchor': 'end' })
        : text(middle, box.bottom + 18, fitted(name, room), { 'text-anchor': 'middle' }),
    )
    if (value === undefined) {
      segments.push([])
      continue
    }
    const at = along(value),
      thick = room * 0.64
    if (plot.kind === 'line') {
      segments.at(-1)?.push(`${middle},${at}`)
      marks.push({ tag: 'circle', at: { cx: middle, cy: at, r: 3.5, fill: accent } })
    } else {
      const start = Math.min(at, zero),
        size = Math.abs(at - zero)
      marks.push({
        tag: 'rect',
        at: sideways
          ? { x: start, y: middle - thick / 2, width: size, height: thick, fill: accent }
          : { x: middle - thick / 2, y: start, width: thick, height: size, fill: accent },
      })
    }
  }
  for (const points of segments)
    if (points.length > 1)
      marks.push({ tag: 'polyline', at: { points: points.join(' '), fill: 'none', stroke: accent, 'stroke-width': 2 } })
  return marks
}

function scheduleMarks({ label, width }: Content, plan: NonNullable<Frame['calendar']>): readonly Mark[] {
  const marks: Mark[] = [text(12, 22, fitted(label, width - 24), { 'font-size': 14, 'font-weight': 'bold' })]
  const first = Math.min(...plan.tasks.map((task) => ordinal(task.start))),
    last = Math.max(...plan.tasks.map((task) => ordinal(task.end)))
  const starts = plan.tasks.map((task) => task.start).sort(),
    ends = plan.tasks.map((task) => task.end).sort()
  const left = 12,
    day = (width - 24) / (last - first + 1)
  marks.push(
    text(left, 42, starts[0] ?? '', { fill: soft, 'font-size': 11 }),
    text(width - 12, 42, ends.at(-1) ?? '', { fill: soft, 'font-size': 11, 'text-anchor': 'end' }),
  )
  const lanes = [...new Set(plan.tasks.map((task) => task.lane))].sort((a, b) => a - b)
  for (const task of plan.tasks) {
    const x = left + (ordinal(task.start) - first) * day,
      y = 52 + lanes.indexOf(task.lane) * 28,
      long = (ordinal(task.end) - ordinal(task.start) + 1) * day
    marks.push(
      { tag: 'rect', at: { x, y, width: long, height: 22, rx: 4, fill: '#d6e4fb', stroke: accent } },
      text(x + 6, y + 15, fitted(task.label, Math.max(long, width - 12 - x) - 12)),
    )
  }
  return marks
}

/** What a frame shows in place of its label, or nothing for an ordinary frame. */
export function contentMarks(frame: Content): readonly Mark[] | undefined {
  if (frame.matrix !== undefined)
    return frame.matrix.plot === undefined
      ? tableMarks(frame.matrix)
      : chartMarks(frame, frame.matrix, frame.matrix.plot)
  return frame.calendar === undefined ? undefined : scheduleMarks(frame, frame.calendar)
}
