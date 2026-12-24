import { faceBounds } from './face.ts'
import { calendar } from './calendar.ts'
import { branches } from './branches.ts'
import { Margin, type Comment, type HasMargin } from '../drawing/model/margin.ts'
import { artwork, fits } from './media.ts'
import { matrix } from './matrix.ts'
import { compatible, entity } from './semantic.ts'
import { style } from './style.ts'
import { UserText, lastingNumber, lastingText, record } from '../kernel/define/ids.ts'
import { isRefusal, refuse, type Refusal } from '../kernel/define/refusal.ts'
import { z } from 'zod'
import { objectId } from './spatial-index.ts'
import type { Connector } from './connector.ts'
import type { Region } from './viewport.ts'

export const distance = lastingNumber('WorldDistance').refine((n) => Math.abs(n) <= 17_592_186_044_416)
export const extent = lastingNumber('WorldExtent').refine((n) => n > 0 && n <= 17_592_186_044_416)
export const label = lastingText('FrameLabel', 32767)
export const position = record({ parent: objectId.nullable(), x: distance, y: distance })
export const noteOwner = lastingText('NoteOwner', 200, /\S/)
export const frame = record({
  id: objectId,
  parent: objectId.nullable(),
  x: distance,
  y: distance,
  width: extent,
  height: extent,
  label,
  clip: z.boolean(),
  locked: z.boolean(),
  hidden: z.literal(true).optional(),
  style: style.optional(),
  noteOwner: noteOwner.optional(),
  entity: entity.optional(),
  matrix: matrix.optional(),
  calendar: calendar.optional(),
  artwork: artwork.optional(),
  branches: branches.optional(),
}).refine((f) => fits(f.artwork, f.width, f.height))
export type Frame = z.output<typeof frame>
export type FrameId = Frame['id']
export function commentPoint(at: string) {
  const [key, x, y, rest] = at.split('/')
  const id = objectId.safeParse(key)
  if (!id.success || rest !== undefined) return undefined
  if (x === undefined) return { id: id.data, x: 0.5, y: 0.5 }
  const ratio = /^(?:0(?:\.[0-9]+)?|1(?:\.0+)?)$/
  if (y === undefined || !ratio.test(x) || !ratio.test(y)) return undefined
  return { id: id.data, x: Number(x), y: Number(y) }
}
export const boardTemplate = record({ tags: z.array(z.string().trim().min(1).max(64)).max(32).readonly() })
export type BoardTemplate = z.output<typeof boardTemplate>
export interface BoardReader extends HasMargin {
  readonly template: BoardTemplate | undefined
  readonly edges: ReadonlyMap<Connector['id'], Connector>
  readonly title: string
  readonly frames: ReadonlyMap<FrameId, Frame>
  readonly children: ReadonlyMap<FrameId, ReadonlySet<FrameId>>
}
export class Board implements BoardReader {
  readonly template: BoardTemplate | undefined
  readonly margin: Margin
  readonly anchorFor = (at: string) => {
    const point = commentPoint(at)
    return point !== undefined && this.frames.has(point.id) ? UserText.safeParse(at).data : undefined
  }
  readonly addressOf = (at: UserText) => this.anchorFor(at)
  readonly title: string
  readonly #edges = new Map<Connector['id'], Connector>()
  get edges(): ReadonlyMap<Connector['id'], Connector> {
    return this.#edges
  }
  connect(edge: Connector): void {
    this.#edges.set(edge.id, edge)
  }
  disconnect(id: Connector['id']): void {
    this.#edges.delete(id)
  }
  readonly #frames = new Map<FrameId, Frame>()
  readonly #children = new Map<FrameId, Set<FrameId>>()
  constructor(title: string, frames: readonly Frame[], comments: readonly Comment[] = [], template?: BoardTemplate) {
    this.template = template
    this.margin = new Margin({ comments, links: [], sources: [] })
    this.title = title
    for (const item of frames) this.put(item)
  }
  get frames(): ReadonlyMap<FrameId, Frame> {
    return this.#frames
  }
  get children(): ReadonlyMap<FrameId, ReadonlySet<FrameId>> {
    return this.#children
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
interface FramePreview {
  readonly id: FrameId
  readonly x: number
  readonly y: number
}
export function scene(state: BoardReader | undefined, preview?: FramePreview) {
  return locations(state === undefined ? [] : paintOrder(state), preview)
}
export function frameInWorld(board: BoardReader, key: string) {
  const id = objectId.safeParse(key)
  if (!id.success) return undefined
  const chain = ancestry(board, id.data)
  return isRefusal(chain) ? undefined : locations(chain).at(-1)
}
function locations(frames: readonly Frame[], preview?: FramePreview) {
  const placed = new Map<FrameId, Placed>()
  return frames.map((item) => {
    const parent = item.parent === null ? undefined : placed.get(item.parent)
    const x = item.id === preview?.id ? preview.x : item.x + (parent?.x ?? 0)
    const y = item.id === preview?.id ? preview.y : item.y + (parent?.y ?? 0)
    const box = { left: x, top: y, right: x + item.width, bottom: y + item.height }
    const face = faceBounds(item, x, y)
    const paint = parent?.clip === undefined ? face : intersect(face, parent.clip)
    const clip = parent?.clip === undefined ? box : intersect(box, parent.clip)
    placed.set(item.id, { x, y, clip: item.clip ? clip : parent?.clip })
    return {
      ...item,
      x,
      y,
      local: { x: item.x, y: item.y },
      ...(item.branches !== undefined && parent?.clip !== undefined ? { mapClip: parent.clip } : {}),
      paint: paint.left < paint.right && paint.top < paint.bottom ? paint : null,
    }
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

export function validTree(state: BoardReader): boolean {
  for (const edge of state.edges.values()) {
    if (!compatible(edge.semantic, state.frames.get(edge.from.id)?.entity, state.frames.get(edge.to.id)?.entity))
      return false
  }
  let reached = 0
  for (const root of state.frames.values()) {
    if (root.parent !== null) continue
    const count = subtreeSize(state, root, root.x, root.y)
    if (count === undefined) return false
    reached += count
  }
  return reached === state.frames.size
}
