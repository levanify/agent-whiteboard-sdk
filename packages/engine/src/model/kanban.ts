import { Result } from 'effect'
import { mustBe } from '../kernel/define/must-be.ts'
import { readAs } from '../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../kernel/define/refusal.ts'
import { cardHeight } from '../layout/card.ts'
import { card as cardPart } from './card.ts'
import { ancestry, type BoardReader, extent, type Frame, type FrameId, frame, origin } from './frame.ts'
import { objectId } from './spatial-index.ts'
import { type LaneWay, lanesLaid } from './swimlanes.ts'

/** Where things stand in a kanban, in board units. */
export const kanbanGrid = { edge: 16, title: 48, between: 12, width: 264, heading: 44, inset: 12, gap: 10, least: 320 }
export interface KanbanColumn {
  readonly frame: Frame
  readonly cards: readonly Frame[]
}
/** A kanban, or a frame with swimlanes: its lanes are the columns, and what is in them stands where people put it. */
export interface Kanban {
  /** Nothing for a column that was taken out of its kanban. */
  readonly board: Frame | undefined
  /** How the lanes lie, if these are swimlanes. */
  readonly way?: LaneWay | undefined
  readonly columns: readonly KanbanColumn[]
}

const inside = (state: BoardReader, id: FrameId): readonly Frame[] =>
  [...(state.children.get(id) ?? [])].flatMap((child) => state.frames.get(child) ?? [])
const columnIn = (state: BoardReader, column: Frame): KanbanColumn => ({
  frame: column,
  cards: inside(state, column.id).toSorted((a, b) => a.y - b.y || a.x - b.x),
})
/** The swimlanes of a frame, from the first to the last. */
function lanesIn(state: BoardReader, board: Frame): Kanban | undefined {
  const lanes = inside(state, board.id).filter(({ lane }) => lane !== undefined),
    way = lanes[0]?.lane,
    side = way === 'down' ? 'x' : 'y'
  if (way === undefined) return undefined
  return { board, way, columns: lanes.sort((a, b) => a[side] - b[side]).map((one) => ({ frame: one, cards: [] })) }
}
/** The kanban that a frame is, or is a column of, or is a card in, and the same for swimlanes and the frame around them. */
export function kanbanOf(state: BoardReader, id: FrameId): Kanban | undefined {
  const item = state.frames.get(id)
  if (item === undefined) return undefined
  if (item.kanban === 'board')
    return {
      board: item,
      columns: inside(state, id)
        .filter((one) => one.kanban === 'column')
        .sort((a, b) => a.x - b.x)
        .map((one) => columnIn(state, one)),
    }
  const parent = item.parent === null ? undefined : state.frames.get(item.parent)
  if (item.kanban === 'column')
    return parent?.kanban === 'board'
      ? kanbanOf(state, parent.id)
      : { board: undefined, columns: [columnIn(state, item)] }
  if (item.lane !== undefined) return parent && lanesIn(state, parent)
  return parent?.kanban === 'column' ? kanbanOf(state, parent.id) : lanesIn(state, item)
}
/** Whether this is the frame around swimlanes. */
export const holdsLanes = (state: Pick<BoardReader, 'frames' | 'children'>, id: FrameId): boolean =>
  [...(state.children.get(id) ?? [])].some((one) => state.frames.get(one)?.lane !== undefined)
/** Whether a kanban gives this its place: a column, or a card or anything else in one. Swimlanes get theirs too. */
export const isSeated = (
  state: Pick<BoardReader, 'frames'>,
  { parent, lane }: Pick<Frame, 'parent' | 'lane'>,
): boolean => parent !== null && (lane !== undefined || state.frames.get(parent)?.kanban !== undefined)
export const columnOf = (state: Pick<BoardReader, 'frames'>, item: Pick<Frame, 'parent'>): Frame | undefined => {
  const parent = item.parent === null ? undefined : state.frames.get(item.parent)
  return parent?.kanban === 'column' ? parent : undefined
}

/** A card outside its column. It takes the name of the column with it as its status. */
export function withStatus(item: Frame, column: Frame | undefined): Frame {
  const status = column?.label.trim().slice(0, 100)
  if (item.card === undefined || status === undefined || status === '') return item
  const card = mustBe(cardPart, { ...item.card, status })
  return mustBe(frame, { ...item, card, height: cardHeight(item, { ...item, card }) })
}

/** A card gets as wide as its column, and higher if its words need more lines there. */
function cardIn(item: Frame, room: number): Pick<Frame, 'width' | 'height'> {
  const width = mustBe(extent, Math.max(80, room))
  return { width, height: mustBe(extent, cardHeight(item, { ...item, width, card: item.card ?? {} })) }
}

/** Puts the columns side by side and the cards of each below one another, and gives all of it just enough room. */
export function laid({ board, way, columns }: Kanban): readonly Frame[] {
  if (way !== undefined) {
    const lanes = columns.map(({ frame }) => frame)
    return lanesLaid(way, board, lanes)
  }
  const { edge, title, between, heading, inset, gap, least } = kanbanGrid
  const frames: Frame[] = []
  const filled = columns.map(({ frame: column, cards }) => {
    let y = heading
    for (const item of cards) {
      const at = { ...item, parent: column.id, x: inset, y }
      const next = mustBe(frame, item.card === undefined ? at : { ...at, ...cardIn(item, column.width - 2 * inset) })
      frames.push(next)
      y += next.height + gap
    }
    return y - gap + inset
  })
  const height = Math.max(least, ...filled)
  let x = edge
  for (const { frame: column } of columns) {
    frames.push(
      mustBe(frame, board === undefined ? { ...column, height } : { ...column, parent: board.id, x, y: title, height }),
    )
    x += column.width + between
  }
  if (board !== undefined)
    frames.unshift(mustBe(frame, { ...board, width: Math.max(200, x - between + edge), height: title + height + edge }))
  return frames
}

/** The same kanban with other frames in the places of those with their IDs. */
export const withFrames = (kanban: Kanban, frames: ReadonlyMap<FrameId, Frame>): Kanban => ({
  ...kanban,
  columns: kanban.columns.map(({ frame, cards }) => ({ frame, cards: cards.map((one) => frames.get(one.id) ?? one) })),
})
/** The same kanban with a card at another place, or without it. */
export function withCard(
  kanban: Kanban,
  card: Frame,
  to?: { readonly column: FrameId; readonly before: FrameId | null },
): Kanban {
  return {
    ...kanban,
    columns: kanban.columns.map((column) => {
      const cards = column.cards.filter((one) => one.id !== card.id)
      if (column.frame.id !== to?.column) return { ...column, cards }
      const at = to.before === null ? -1 : cards.findIndex((one) => one.id === to.before)
      return { ...column, cards: cards.toSpliced(at < 0 ? cards.length : at, 0, card) }
    }),
  }
}

export const freshId = (next: () => string): string => `b_${next().replace(/[^a-zA-Z0-9]/g, '')}`
export function existing(state: BoardReader, id: string) {
  const key = readAs(objectId, id),
    item = Result.isSuccess(key) ? state.frames.get(key.success) : undefined
  return item ?? refuse('deleted', 'Choose an existing frame')
}
export function inWorld(state: BoardReader, item: Frame) {
  const chain = ancestry(state, item.id)
  return isRefusal(chain) ? chain : origin(chain)
}
const face = {
  preset: 'rounded',
  colour: '#192738',
  size: 14,
  bold: false,
  italic: false,
  borderColour: '#cbd2db',
} as const
export const kanbanLook = {
  board: { ...face, fill: '#ffffff', bold: true },
  column: { ...face, fill: '#eef2f7', bold: true },
  card: { ...face, fill: '#ffffff' },
}
