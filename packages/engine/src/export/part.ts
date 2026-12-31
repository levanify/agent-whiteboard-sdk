import type { FontBook } from '../drawing/fonts/font-book.ts'
import { groupOf } from '../edits/frames/insert-frames.ts'
import { isRefusal, type Refusal, refuse } from '../kernel/define/refusal.ts'
import { formulasOf } from '../layout/formula.ts'
import { drawnExtent, inReadingOrder } from '../layout/presentation.ts'
import { routes } from '../layout/routes.ts'
import { type End, framesOf } from '../model/connector.ts'
import { copiedContent } from '../model/copied-content.ts'
import { Board, type BoardReader, type Frame, type FrameId, scene } from '../model/frame.ts'
import type { Matrix } from '../model/matrix.ts'
import { withShownPictures } from './shown-pictures.ts'

export interface Area {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}
/** What to export: these frames with all that is in them, or this part of the board, or the whole board. */
export interface Wanted {
  readonly ids?: readonly string[] | undefined
  readonly region?: Area | undefined
}

/**
 * A board of only these frames and what is in them. They stay where they are on the page. A line comes along when all
 * the frames it is attached to are there. One that is attached to nothing is asked for too, or lies in one of the frames.
 */
export function onlyFrames(state: BoardReader, ids: readonly string[]): BoardReader | Refusal {
  const group = ids.length === 0 ? undefined : groupOf(state, ids)
  if (group === undefined) return refuse('deleted', 'Choose frames that are on the board')
  const asked = new Set(ids),
    tables = new Map<FrameId, Matrix>(group.tables?.map(({ id, matrix }) => [id, matrix])),
    left = (id: FrameId) => (tables.has(id) ? undefined : id)
  // A chart that comes without its table has the numbers of its own.
  const part = new Board(
      state.title,
      group.frames.map((item) => copiedContent(item, left, item.chart && tables.get(item.chart.table))),
    ),
    roots = group.frames.filter((frame) => frame.parent === null)
  part.dress(state.theme)
  part.paint(state.background)
  const isIn = (end: End, { x, y, width, height }: Area): boolean =>
    !('id' in end) && end.x >= x && end.x <= x + width && end.y >= y && end.y <= y + height
  for (const edge of state.edges.values()) {
    const held = framesOf(edge)
    if (
      held.length === 0
        ? asked.has(edge.id) || roots.some((frame) => isIn(edge.from, frame) && isIn(edge.to, frame))
        : held.every((id) => part.frames.has(id))
    )
      part.connect(edge)
  }
  return part
}

/** The smallest area that shows everything, with some room around it. */
function wholeArea(state: BoardReader, margin = 24): Area {
  const lines = routes(state),
    box = drawnExtent(scene(state), isRefusal(lines) ? [] : lines)
  if (box === undefined) return { x: 0, y: 0, width: 400, height: 300 }
  return { x: box.x - margin, y: box.y - margin, width: box.width + 2 * margin, height: box.height + 2 * margin }
}

/** The frames that are not in another frame: the slides in their order, then the others as people read them. */
export function topFrames(state: BoardReader): readonly Frame[] {
  const roots = inReadingOrder([...state.frames.values()].filter((frame) => frame.parent === null))
  return [
    ...roots.filter((frame) => frame.slide !== undefined).toSorted((a, b) => (a.slide ?? 0) - (b.slide ?? 0)),
    ...roots.filter((frame) => frame.slide === undefined),
  ]
}

/** What pages and slides are drawn with. A calendar marks the day `today`. */
export interface Pen {
  readonly fonts: FontBook
  readonly today: string
}
/** One part of a board that is drawn by itself: a picture, a page or a slide. */
export interface Sheet {
  readonly state: BoardReader
  readonly area: Area
  readonly name: string
  /** Its frame is hidden while presenting. */
  readonly isHidden: boolean
}
const mostSheets = 500

/**
 * All that is wanted on one sheet, or one sheet for each frame that is not in another. These are for other people, so
 * cropped pictures have only the part that shows.
 */
export async function sheetsOf(
  state: BoardReader,
  { ids, region }: Wanted,
  each: 'one' | 'frames',
): Promise<{ readonly sheets: readonly Sheet[]; readonly leftOut: readonly string[] } | Refusal> {
  const chosen = ids === undefined ? state : onlyFrames(state, ids)
  if (isRefusal(chosen)) return chosen
  await formulasOf(chosen.frames.values())
  const { state: part, leftOut: pictures } = await withShownPictures(chosen),
    leftOut = chosen.margin.comments.length === 0 ? pictures : ['Comments', ...pictures]
  if (each === 'one')
    return {
      sheets: [{ state: part, area: region ?? wholeArea(part), name: state.title || 'Board', isHidden: false }],
      leftOut,
    }
  if (region !== undefined) return refuse('invalid', 'Choose a region or one page for each frame, not both')
  const tops = topFrames(part)
  if (tops.length === 0) return refuse('invalid', 'There is nothing on this board yet')
  if (tops.length > mostSheets) return refuse('too_many', `Choose at most ${mostSheets} frames, or put all on one page`)
  const sheets: Sheet[] = [],
    drawn = new Set<string>()
  for (const [index, { id, label, hidden }] of tops.entries()) {
    const own = onlyFrames(part, [id])
    if (isRefusal(own)) return own
    for (const id of own.edges.keys()) drawn.add(id)
    const name = label.split('\n')[0]?.trim().slice(0, 100) || `Page ${index + 1}`
    sheets.push({ state: own, area: wholeArea(own, 4), name, isHidden: hidden === true })
  }
  const apart = part.edges.size - drawn.size
  return { sheets, leftOut: [...leftOut, ...(apart > 0 ? [`Lines that are not in one page (${apart})`] : [])] }
}
