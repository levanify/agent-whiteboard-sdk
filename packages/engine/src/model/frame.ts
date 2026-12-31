import { Result, Schema } from 'effect'
import { type Comment, type HasMargin, Margin } from '../drawing/model/margin.ts'
import { isUpTo } from '../kernel/define/formats.ts'
import { lastingId, lastingNumber, lastingText, record, UserText } from '../kernel/define/ids.ts'
import { ifReads, readAs } from '../kernel/define/read-as.ts'
import { isRefusal, type Refusal, refuse } from '../kernel/define/refusal.ts'
import { trimmed } from '../kernel/define/rewriting.ts'
import { altText, frameData } from './about.ts'
import type { Background } from './background.ts'
import { branches, mapStyle } from './branches.ts'
import { calendar } from './calendar.ts'
import { card } from './card.ts'
import { chart } from './chart.ts'
import { commentSpot } from './comment-spot.ts'
import { type Connector, edgeId, frameOf, framesOf } from './connector.ts'
import { distance } from './distance.ts'
import { paintBounds } from './face.ts'
import { formula } from './formula.ts'
import { webLink } from './link.ts'
import { type Matrix, matrix } from './matrix.ts'
import { artwork, fits } from './media.ts'
import { reactionsOn } from './reaction.ts'
import { runs, wordsOf } from './run.ts'
import { compatible, entity } from './semantic.ts'
import { slideFields } from './slide.ts'
import { objectId } from './spatial-index.ts'
import { style } from './style.ts'
import { tags } from './tag.ts'
import type { Theme } from './theme.ts'
import type { Region } from './viewport.ts'

export { distance }
export const extent = lastingNumber('WorldExtent').check(Schema.makeFilter((n) => n > 0 && n <= 17_592_186_044_416))
export const label = lastingText('FrameLabel', 32767)
export const position = record({ parent: Schema.NullOr(objectId), x: distance, y: distance })
export const noteOwner = lastingText('NoteOwner', 200, /\S/)
/** Frames with the same one are selected and moved together. */
export const groupId = lastingId('FrameGroup', 'g_')
export const frame = record({
  id: objectId,
  parent: Schema.NullOr(objectId),
  x: distance,
  y: distance,
  width: extent,
  height: extent,
  label,
  clip: Schema.Boolean,
  locked: Schema.Boolean,
  hidden: Schema.optional(Schema.Literal(true)),
  /** It gets larger by itself when something in it comes near its sides. */
  grows: Schema.optional(Schema.Literal(true)),
  style: Schema.optional(style),
  noteOwner: Schema.optional(noteOwner),
  entity: Schema.optional(entity),
  matrix: Schema.optional(matrix),
  calendar: Schema.optional(calendar),
  artwork: Schema.optional(artwork),
  branches: Schema.optional(branches),
  mapStyle: Schema.optional(mapStyle),
  chart: Schema.optional(chart),
  card: Schema.optional(card),
  kanban: Schema.optional(Schema.Literals(['board', 'column'])),
  /** A swimlane. The lanes of one frame touch each other, and it is as large as all of them. */
  lane: Schema.optional(Schema.Literals(['across', 'down'])),
  formula: Schema.optional(formula),
  group: Schema.optional(groupId),
  ...slideFields,
  link: Schema.optional(webLink),
  tags: Schema.optional(tags),
  reactions: Schema.optional(reactionsOn),
  /** The label again in parts, when they do not all look the same. */
  runs: Schema.optional(runs),
  alt: Schema.optional(altText),
  data: Schema.optional(frameData),
}).check(
  Schema.makeFilter((f) => fits(f.artwork, f.width, f.height)),
  Schema.makeFilter((f) => f.alt === undefined || f.artwork?.kind !== 'picture', {
    message: 'Describe a picture in its artwork',
  }),
  Schema.makeFilter((f) => f.runs === undefined || wordsOf(f.runs) === f.label, {
    message: 'The runs together are the label',
  }),
)
export type Frame = typeof frame.Type
export type FrameId = Frame['id']
export const boardTemplate = record({
  tags: Schema.Array(trimmed.check(Schema.isMinCodePoints(1), isUpTo(64)))
    .check(Schema.isMaxLength(32))
    .annotate({ readOnly: true }),
})
export type BoardTemplate = typeof boardTemplate.Type
export interface BoardReader extends HasMargin {
  readonly template: BoardTemplate | undefined
  readonly edges: ReadonlyMap<Connector['id'], Connector>
  readonly title: string
  readonly frames: ReadonlyMap<FrameId, Frame>
  readonly children: ReadonlyMap<FrameId, ReadonlySet<FrameId>>
  /** What new things look like. Those that are there have their own look already. */
  readonly theme?: Theme | undefined
  readonly background: Background | undefined
}
export class Board implements BoardReader {
  readonly template: BoardTemplate | undefined
  readonly margin: Margin
  readonly anchorFor = (at: string) => {
    const spot = commentSpot(at),
      isThere =
        spot !== undefined &&
        (spot.on === 'board' || (spot.on === 'line' ? this.edges.has(spot.id) : this.frames.has(spot.id)))
    return isThere ? ifReads(UserText, at) : undefined
  }
  readonly addressOf = (at: UserText) => this.anchorFor(at)
  readonly title: string
  readonly #edges = new Map<Connector['id'], Connector>()
  get edges(): ReadonlyMap<Connector['id'], Connector> {
    return this.#edges
  }
  /** A new one is drawn over the others, or right below the one it is said to be under. */
  connect(edge: Connector, under?: Connector['id']): void {
    const edges = [...this.#edges.values()],
      at = this.#edges.has(edge.id) ? -1 : edges.findIndex((one) => one.id === under)
    this.#edges.set(edge.id, edge)
    for (const one of at < 0 ? [] : edges.slice(at)) {
      this.#edges.delete(one.id)
      this.#edges.set(one.id, one)
    }
  }
  disconnect(id: Connector['id']): void {
    this.#edges.delete(id)
  }
  readonly #frames = new Map<FrameId, Frame>()
  readonly #children = new Map<FrameId, Set<FrameId>>()
  constructor(title: string, frames: readonly Frame[], comments: readonly Comment[] = [], template?: BoardTemplate) {
    this.template = template
    this.margin = new Margin(comments)
    this.title = title
    for (const item of frames) this.put(item)
  }
  get frames(): ReadonlyMap<FrameId, Frame> {
    return this.#frames
  }
  get children(): ReadonlyMap<FrameId, ReadonlySet<FrameId>> {
    return this.#children
  }
  #theme: Theme | undefined
  get theme(): Theme | undefined {
    return this.#theme
  }
  dress(theme: Theme | undefined): void {
    this.#theme = theme
  }
  #background: Background | undefined
  get background(): Background | undefined {
    return this.#background
  }
  paint(background: Background | undefined): void {
    this.#background = background
  }
  put(item: Frame): void {
    if (this.#frames.get(item.id)?.parent !== item.parent) {
      this.#unlink(item.id)
      if (item.parent !== null) {
        const siblings = this.#children.get(item.parent) ?? new Set<FrameId>()
        siblings.add(item.id)
        this.#children.set(item.parent, siblings)
      }
    }
    this.#frames.set(item.id, item)
  }
  #unlink(id: FrameId): void {
    const parent = this.#frames.get(id)?.parent
    if (parent === undefined || parent === null) return
    const siblings = this.#children.get(parent)
    siblings?.delete(id)
    if (siblings?.size === 0) this.#children.delete(parent)
  }
  restack(parent: FrameId | null, order: readonly FrameId[]): void {
    const contents = Array.from(this.#frames.values())
    let index = 0
    for (const [slot, item] of contents.entries()) {
      if (item.parent !== parent) continue
      const id = order[index++]
      const replacement = id === undefined ? undefined : this.#frames.get(id)
      if (replacement === undefined) throw new Error('Missing checked sibling')
      contents[slot] = replacement
    }
    this.#frames.clear()
    for (const item of contents) this.#frames.set(item.id, item)
  }
  remove(id: FrameId): void {
    this.#unlink(id)
    this.#frames.delete(id)
  }
  /** Gives what puts all frames and lines back into the order of now. What is taken out and put in again is last. */
  rememberOrder(): () => void {
    const frames = [...this.#frames.keys()],
      edges = [...this.#edges.keys()],
      children = [...this.#children].map(([parent, ids]) => [parent, [...ids]] as const)
    return () => {
      inOrder(this.#frames, frames)
      inOrder(this.#edges, edges)
      this.#children.clear()
      for (const [parent, ids] of children) this.#children.set(parent, new Set(ids))
    }
  }
}
function inOrder<Id, Item>(all: Map<Id, Item>, order: readonly Id[]): void {
  for (const id of order) {
    const item = all.get(id)
    if (item === undefined) continue
    all.delete(id)
    all.set(id, item)
  }
}

export function ancestry(
  state: BoardReader,
  id: FrameId | null,
  exclude?: FrameId,
): readonly Frame[] | Refusal<'deleted' | 'invalid'> {
  const chain: Frame[] = []
  const seen = new Set<FrameId>()
  let next = id
  while (next !== null) {
    if (next === exclude || seen.has(next)) return refuse('invalid', 'A frame cannot contain itself')
    const item = state.frames.get(next)
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    seen.add(next)
    chain.push(item)
    next = item.parent
  }
  return chain.reverse()
}

/** A frame as a refusal names it. */
export const called = ({ id, label }: Pick<Frame, 'id' | 'label'>): string => {
  const [first = ''] = label.trim().split('\n')
  return first === '' ? id : `"${first.length > 40 ? `${first.slice(0, 40)}...` : first}" (${id})`
}
/** Why nothing in this chain of frames can change, if one of them is locked. */
export function heldBy(chain: readonly Frame[]) {
  const held = chain.find(({ locked }) => locked)
  return held && refuse('locked', `${called(held)} is locked. Unlock it first`)
}

export function origin(chain: readonly Frame[]) {
  let x = 0,
    y = 0
  for (const item of chain) {
    x += item.x
    y += item.y
  }
  return { x, y }
}

function intersect(a: Region, b: Region): Region {
  return {
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  }
}

export function siblings(state: BoardReader, parent: FrameId | null): readonly FrameId[] {
  return Array.from(state.frames.values())
    .filter((item) => item.parent === parent)
    .map((item) => item.id)
}

function paintOrder(state: BoardReader): readonly Frame[] {
  const groups = new Map<FrameId | null, Frame[]>()
  for (const item of state.frames.values()) {
    const group = groups.get(item.parent) ?? []
    group.push(item)
    groups.set(item.parent, group)
  }
  const ordered: Frame[] = [],
    stack = (groups.get(null) ?? []).reverse()
  while (stack.length > 0) {
    const frame = stack.pop()
    if (frame === undefined) break
    ordered.push(frame)
    for (const item of (groups.get(frame.id) ?? []).reverse()) stack.push(item)
  }
  return ordered
}

interface Placed {
  readonly x: number
  readonly y: number
  readonly clip?: Region | undefined
}
/** Where a frame is shown before the board is changed, in world coordinates. */
export type FramePreview = Partial<Pick<Frame, 'artwork'>> & {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}
export function scene(state: BoardReader | undefined, preview?: ReadonlyMap<string, FramePreview>) {
  return locations(state, state === undefined ? [] : paintOrder(state), preview)
}
export function frameInWorld(board: BoardReader, key: string) {
  const id = readAs(objectId, key)
  if (Result.isFailure(id)) return undefined
  const chain = ancestry(board, id.success)
  return isRefusal(chain) ? undefined : locations(board, chain).at(-1)
}
interface Seen {
  readonly parent: Placed | undefined
  readonly source: Matrix | undefined
  readonly placed: Placed
  readonly shown: ReturnType<typeof located>
}
/** A frame that stayed where it was comes out as the same object, so that thousands need not be drawn again for one. */
const seen = new WeakMap<Frame, Seen>()
function located(item: Frame, x: number, y: number, parent: Placed | undefined, source: Matrix | undefined) {
  const face = paintBounds(item, x, y),
    paint = parent?.clip === undefined ? face : intersect(face, parent.clip)
  return {
    ...item,
    x,
    y,
    local: { x: item.x, y: item.y },
    ...(source === undefined ? {} : { source }),
    ...(item.branches !== undefined && parent?.clip !== undefined ? { mapClip: parent.clip } : {}),
    paint: paint.left < paint.right && paint.top < paint.bottom ? paint : null,
  }
}
function locations(
  state: BoardReader | undefined,
  frames: readonly Frame[],
  preview?: ReadonlyMap<string, FramePreview>,
) {
  const places = new Map<FrameId, Placed>()
  return frames.map((saved) => {
    const change = preview?.get(saved.id),
      parent = saved.parent === null ? undefined : places.get(saved.parent),
      source: Matrix | undefined = saved.chart && state?.frames.get(saved.chart.table)?.matrix
    const known = change === undefined ? seen.get(saved) : undefined
    if (known !== undefined && known.parent === parent && known.source === source) {
      places.set(saved.id, known.placed)
      return known.shown
    }
    const item = change === undefined ? saved : ({ ...saved, ...change, x: saved.x, y: saved.y } as Frame),
      x = change?.x ?? item.x + (parent?.x ?? 0),
      y = change?.y ?? item.y + (parent?.y ?? 0),
      box = { left: x, top: y, right: x + item.width, bottom: y + item.height },
      clip = parent?.clip === undefined ? box : intersect(box, parent.clip),
      placed = { x, y, clip: item.clip ? clip : parent?.clip },
      shown = located(item, x, y, parent, source)
    places.set(saved.id, placed)
    if (change === undefined) seen.set(saved, { parent, source, placed, shown })
    return shown
  })
}

export function subtreeSize(state: BoardReader, item: Frame, x: number, y: number): number | undefined {
  const pending = [{ item, x, y }]
  let count = 0
  for (const current of pending) {
    if (current.x + current.item.width <= current.x || current.y + current.item.height <= current.y) return undefined
    count++
    for (const id of state.children.get(current.item.id) ?? []) {
      const child = state.frames.get(id)
      if (child === undefined) return undefined
      pending.push({ item: child, x: current.x + child.x, y: current.y + child.y })
    }
  }
  return count
}

/** Why a connector cannot have the ends it has, if it cannot. */
export function badEnds(state: Pick<BoardReader, 'frames'>, edge: Connector) {
  const { from, to } = edge
  if (framesOf(edge).some((id) => !state.frames.has(id))) return refuse('deleted', 'Choose existing endpoints')
  const entityAt = (end: Connector['from']) => {
    const id = frameOf(end)
    return id === undefined ? undefined : state.frames.get(id)?.entity
  }
  if (!compatible(edge.semantic, entityAt(from), entityAt(to)))
    return refuse('invalid', 'This line belongs to a diagram. Both its ends have to be parts of a diagram of that kind')
  if ('id' in from ? 'id' in to && from.id === to.id : !('id' in to) && from.x === to.x && from.y === to.y)
    return refuse('invalid', 'Choose two different endpoints')
  return undefined
}

export function validTree(state: BoardReader): boolean {
  for (const edge of state.edges.values()) if (badEnds(state, edge) !== undefined) return false
  let reached = 0
  for (const root of state.frames.values()) {
    if (root.parent !== null) continue
    const count = subtreeSize(state, root, root.x, root.y)
    if (count === undefined) return false
    reached += count
  }
  return reached === state.frames.size
}
export function connectorAt(state: BoardReader, id: string) {
  const known = ifReads(edgeId, id)
  return known && state.edges.get(known)
}
