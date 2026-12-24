import type { Frame } from '../model/frame.ts'
import type { Matrix, Plot } from '../model/matrix.ts'
import { cardLayout } from './card.ts'
import { drawChart } from './chart.ts'
import type { Drawn } from './chart-parts.ts'
import { formulaMarks } from './formula.ts'
import type { Mark } from './mark.ts'
import { fitted } from './measure.ts'
import { paletteOf, pensOf } from './palette.ts'
import { scheduleMarks } from './schedule.ts'
import { tableMarks } from './table.ts'

export type { Mark } from './mark.ts'
export { blockSize, cellLines, cellRoom, faultColour, resultText } from './table.ts'

type Content = Pick<
  Frame,
  'label' | 'matrix' | 'calendar' | 'chart' | 'card' | 'kanban' | 'formula' | 'style' | 'tags'
> & {
  readonly width: number
  readonly height: number
  /** The table that a chart follows. */
  readonly source?: Matrix
}

/** The chart in a frame, or nothing if it shows none. */
export function chartIn(frame: Content): Drawn | undefined {
  const plot: Plot | undefined = frame.chart?.plot ?? frame.matrix?.plot
  return plot === undefined
    ? undefined
    : drawChart(frame, frame.chart === undefined ? frame.matrix : frame.source, plot)
}
/** The day it is where this runs. */
function todayHere(): string {
  const now = new Date()
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-')
}

/** What a frame shows in place of its label, or nothing for an ordinary frame. */
export function contentMarks(frame: Content, today = todayHere()): readonly Mark[] | undefined {
  const chart = chartIn(frame)
  if (chart !== undefined) return chart.marks
  if (frame.matrix !== undefined) return tableMarks(frame.matrix, frame.style)
  if (frame.calendar !== undefined) return scheduleMarks(frame, frame.calendar, today)
  if (frame.card !== undefined) return cardLayout({ ...frame, card: frame.card }).marks
  if (frame.formula !== undefined) return formulaMarks(frame)
  if (frame.kanban !== undefined)
    return [pensOf(paletteOf(frame.style)).heading(fitted(frame.label, frame.width - 24, 14, true), 14, 28)]
  return undefined
}
