import { Result } from 'effect'
import type { ReadPlan } from '../import/mermaid/gantt.ts'
import type { ReadMap } from '../import/mermaid/mindmap.ts'
import type { ReadPie } from '../import/mermaid/pie.ts'
import type { readMermaid } from '../import/mermaid/read.ts'
import type { ReadDiagram } from '../import/mermaid/sequence.ts'
import type { Context } from '../kernel/define/edit.ts'
import { readAs } from '../kernel/define/read-as.ts'
import { isRefusal, type Refusal, refuse } from '../kernel/define/refusal.ts'
import { calendar } from '../model/calendar.ts'
import { type GraphChange, imported } from '../model/flow.ts'
import type { BoardReader } from '../model/frame.ts'
import { headingHeight } from '../model/matrix.ts'
import { firstStyle } from '../model/style.ts'
import { drawnDiagram } from './drawn-diagram.ts'
import { drawnGraph } from './drawn-graph.ts'
import { widthOf, wrapped } from './measure.ts'
import { scheduleHeight } from './schedule.ts'

interface At {
  readonly x: number
  readonly y: number
}
type Change = GraphChange & { readonly insert: true }
type All = Exclude<ReturnType<typeof readMermaid>, Refusal>
const titleRoom = 60,
  /** Of the messages of a sequence diagram: the first one, and from one to the next. */
  firstRow = 60,
  row = 36,
  noteWidth = 220,
  /** The titles of boxes inside each other stand beside each other. */
  titleColumn = 150
const idFrom = (context: Context, prefix: string) => prefix + context.ids.next().replace(/[^a-zA-Z0-9]/g, '')
const tooFar = () => refuse('invalid', 'Use shorter texts and a place closer to the middle of the board')

/** A diagram with its notes beside it, and with boxes around the messages that belong together. */
function drawnWithNotes({ diagram, asides, spans }: ReadDiagram, { x, y }: At, context: Context) {
  const left = spans.length === 0 ? 0 : 40 + titleColumn * Math.max(...spans.map(({ levels }) => levels)),
    drawn = drawnDiagram({ ...diagram, x: x + left, y }, context)
  if (isRefusal(drawn) || asides.length + spans.length === 0) return drawn
  const right = Math.max(...drawn.frames.map((frame) => frame.x + frame.width)),
    keys = diagram.participants.map(({ key }) => key),
    isSequence = diagram.kind === 'sequence'
  const boxes = spans.map(({ title, first, last, levels }) => ({
    ...{ id: idFrom(context, 'b_'), parent: null, clip: false, locked: false, label: title.replaceAll('\n', ' ') },
    x: x + left - 40 - titleColumn * levels,
    y: y + firstRow + row * first - 20,
    width: right - x - left + 80 + titleColumn * levels,
    height: row * (last - first + 1),
    style: { ...firstStyle('rect'), fill: 'none', bold: true, dash: 'dashed', align: 'left', verticalAlign: 'top' },
  }))
  let free = y
  const style = firstStyle('note')
  const notes = asides.map(({ of, text, after }) => {
    const names = of.map((key) => diagram.participants[keys.indexOf(key)]?.label.replaceAll('\n', ' ')).join(', '),
      // Lines lead from a note to its class, but messages are at their own heights.
      label = isSequence && names !== '' ? `${names}\n${text}` : text
    const height = Math.max(
        60,
        Math.ceil(wrapped(label, noteWidth * 0.8, 1000, style.size).length * style.size * 1.3 + 24),
      ),
      beside = drawn.frames[keys.indexOf(of[0] ?? '')]?.y ?? y,
      at = Math.max(free, isSequence ? y + firstRow + row * after - 20 : beside)
    free = at + height + 20
    return {
      ...{ id: idFrom(context, 'b_'), parent: null, clip: false, locked: false, label, style },
      ...{ x: right + 80, y: at, width: noteWidth, height },
      ...(label !== text && { runs: [{ text: names, bold: true }, { text: `\n${text}` }] }),
    }
  })
  const lines = asides.flatMap(({ of }, i) =>
    isSequence || of[0] === undefined
      ? []
      : [
          {
            ...{ id: idFrom(context, 'e_'), label: '', dash: 'dashed', toHead: 'none' },
            from: { id: drawn.frames[keys.indexOf(of[0])]?.id, side: 'auto' },
            to: { id: notes[i]?.id, side: 'auto' },
          },
        ],
  )
  const all = readAs(imported, {
    insert: true,
    frames: [...boxes, ...drawn.frames, ...notes],
    edges: [...drawn.edges, ...lines],
  })
  return Result.isSuccess(all) ? all.success : tooFar()
}
function titled(change: Change, title: string, { x, y }: At, context: Context) {
  const style = { ...firstStyle('text'), size: 24, bold: true, align: 'left' }
  const heading = {
    ...{ id: idFrom(context, 'b_'), parent: null, clip: false, locked: false, label: title, style, x, y },
    ...{ width: Math.min(1200, Math.max(200, Math.ceil(widthOf(title, style.size, true)) + 40)), height: 44 },
  }
  const all = readAs(imported, { ...change, frames: [heading, ...change.frames] })
  return Result.isSuccess(all) ? all.success : tooFar()
}

const plainFrame = { parent: null, clip: false, locked: false }
function drawnMap({ label, preset, branches }: ReadMap, at: At, context: Context) {
  const box = { ...plainFrame, ...at, label, style: firstStyle(preset), width: 200, height: 80 }
  return checked([{ ...box, id: idFrom(context, 'b_'), ...(branches.length > 0 && { branches }) }])
}
function drawnPie({ parts, title = 'Pie' }: ReadPie, { x, y }: At, context: Context) {
  const rowHeight = 28,
    matrix = {
      columns: [
        { id: 'c_1', label: 'Part', width: 200 },
        { id: 'c_2', label: 'Value', width: 100 },
      ],
      rows: parts.map((cells, i) => ({ id: `r_${i + 1}`, height: rowHeight, cells })),
    }
  const table = {
    ...{ ...plainFrame, id: idFrom(context, 'b_'), x, y, label: title, matrix },
    ...{ width: 300, height: headingHeight + rowHeight * parts.length },
  }
  const plot = { kind: 'pie', labels: 'c_1', values: 'c_2', ...(title.length <= 200 && { title }) }
  const chart = {
    ...{ ...plainFrame, id: idFrom(context, 'b_'), x: x + 340, y, label: title, chart: { table: table.id, plot } },
    ...{ width: 480, height: 340, clip: true },
  }
  return checked([table, chart])
}
const dayText = (day: number): string => {
  const at = new Date(day * 86_400_000)
  return Number.isNaN(at.getTime()) ? '' : at.toISOString().slice(0, 10)
}
function drawnPlan({ tasks, links, title = 'Schedule' }: ReadPlan, at: At, context: Context) {
  const id = (i: number) => `r_${i + 1}`
  const plan = readAs(calendar, {
    kind: 'standalone',
    tasks: tasks.map(({ label, first, last }, i) => ({
      ...{ id: id(i), label, start: dayText(first), end: dayText(last), lane: i },
    })),
    links: links.map(({ from, to }) => ({ from: id(from), to: id(to), lag: 0 })),
  })
  if (Result.isFailure(plan))
    return refuse('invalid', 'Use shorter names, days between the years 0 and 9999, and at most 1000 links')
  const box = {
    ...plainFrame,
    ...at,
    label: title,
    width: 900,
    height: scheduleHeight(plan.success),
    calendar: plan.success,
  }
  return checked([{ ...box, id: idFrom(context, 'b_') }])
}
function checked(frames: readonly object[]) {
  const all = readAs(imported, { insert: true, frames, edges: [] })
  return Result.isSuccess(all) ? all.success : tooFar()
}

/** The frames and lines of a Mermaid text, with their top left corner at x and y. */
export function drawnMermaid(state: BoardReader, { read, title }: All, { x, y }: At, context: Context) {
  const at = { x, y }
  // A schedule and a chart have their title on them.
  if (read.kind === 'plan') return drawnPlan(read, at, context)
  if (read.kind === 'pie') return drawnPie(read, at, context)
  const start = title === undefined ? at : { x, y: y + titleRoom }
  const change =
    read.kind === 'graph'
      ? drawnGraph(state, read, start, context)
      : read.kind === 'map'
        ? drawnMap(read, start, context)
        : drawnWithNotes(read, start, context)
  return isRefusal(change) || title === undefined ? change : titled(change, title, at, context)
}
