import { cosine, sine } from '../drawing/layout/turning.ts'
import { type Box, bendsFrom, boxAt, type Connector, type End, framesOf, type Point } from '../model/connector.ts'
import type { FrameId } from '../model/frame.ts'
import { farTo, shapeIn } from '../model/shape.ts'
import type { Placed } from './obstacles.ts'

export type Side = 'left' | 'right' | 'top' | 'bottom'
/** Where a line touches its side: how far along from the middle, and how far in, as few shapes fill their box. */
export interface Touch {
  readonly along: number
  readonly deep: number
}
export interface Touches {
  readonly from?: Touch | undefined
  readonly to?: Touch | undefined
}
type Which = keyof Touches
/** One end of a line at a frame. */
interface Standing {
  readonly edge: Connector
  readonly which: Which
  readonly frame: Placed
  readonly side: Side
  /** Somebody chose the side, so it is in the middle. The ends of an entity line have counts, which need room. */
  readonly isPlaced: boolean
  /** The frame and its side in one. */
  readonly place: string
  /** The way to what is at the other end, from left to right or from top to bottom. */
  readonly way: number
}

/** The usual room between two ends, enough to tell their heads apart. */
const apart = 40
/** This much at the corners stays free when an end moves to be right opposite the other one. */
const corner = 12
/** Lines with neither a head nor words at a frame can leave it as one, like the branches of a tree. */
const isBare = ({ label, moreLabels, semantic, fromHead = 'none', toHead }: Connector, which: Which): boolean =>
  label === '' &&
  moreLabels === undefined &&
  semantic === undefined &&
  (which === 'from' ? fromHead : toHead) === 'none'

const isLevel = (side: Side): boolean => side === 'left' || side === 'right'
const lengthOut = ({ frame, side }: Pick<Standing, 'frame' | 'side'>): number =>
  isLevel(side) ? frame.width : frame.height
const lengthOf = ({ frame, side }: Pick<Standing, 'frame' | 'side'>): number =>
  isLevel(side) ? frame.height : frame.width

/** From the middle of a side, how far round to a point. */
function wayTo({ x, y, width, height }: Box, side: Side, to: Point): number {
  const across = to.x - x - width / 2,
    down = to.y - y - height / 2
  return isLevel(side)
    ? Math.atan2(down, side === 'right' ? across - width / 2 : -across - width / 2)
    : Math.atan2(across, side === 'bottom' ? down - height / 2 : -down - height / 2)
}

/** How far each of the ends at one side is from its middle. An end that is alone there has no say. */
function spread(ends: readonly Standing[]): ReadonlyMap<Standing, number> {
  const free = ends.filter((end) => !end.isPlaced),
    [first] = ends,
    places = new Map<Standing, number>()
  if (first === undefined || free.length === 0 || ends.length === 1) return places
  const isBranch = ({ edge, which }: Standing) => isBare(edge, which),
    bare = free.filter(isBranch),
    hasTrunk = ends.some((end) => end.isPlaced && isBranch(end))
  if (hasTrunk) for (const end of bare) places.set(end, 0)
  const groups = free.filter((end) => !bare.includes(end)).map((end) => ({ way: end.way, ends: [end] }))
  if (bare.length > 0 && !hasTrunk)
    groups.push({ way: bare.reduce((sum, { way }) => sum + way, 0) / bare.length, ends: bare })
  groups.sort((a, b) => a.way - b.way || (nameOf(a.ends) < nameOf(b.ends) ? -1 : 1))
  const isTaken = free.length < ends.length,
    before = isTaken ? groups.filter(({ way }) => way < 0).length : 0,
    most = isTaken ? 2 * Math.max(before, groups.length - before) + 1 : groups.length,
    step = Math.min(apart, lengthOf(first) / (most + 1))
  for (const [at, group] of groups.entries()) {
    const place = isTaken ? at - before + (at < before ? 0 : 1) : at - (groups.length - 1) / 2
    for (const end of group.ends) places.set(end, place * step)
  }
  return places
}
const nameOf = ([end]: readonly Standing[]): string => (end === undefined ? '' : `${end.edge.id} ${end.which}`)

/** The side that faces something: the one with the most room between them. */
export function facing(box: Box, other: Box, isLevel: boolean): Side {
  const across = [
    ['right', other.x - box.x - box.width],
    ['left', box.x - other.x - other.width],
  ] as const
  const down = [
    ['bottom', other.y - box.y - box.height],
    ['top', box.y - other.y - other.height],
  ] as const
  return [...across, ...(isLevel ? [] : down)].reduce((best, one) => (one[1] > best[1] ? one : best))[0]
}

const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const
/** Where an end alone on its side is right opposite the other one, so that the line between them is straight. */
function facingPlace(own: Standing, other: Standing, along: number): number | undefined {
  const { edge, frame, side, isPlaced } = own
  if (isPlaced || edge.via !== undefined || other.side !== opposite[side]) return undefined
  const across = isLevel(side),
    middle = (box: Placed) => (across ? box.y + box.height / 2 : box.x + box.width / 2),
    place = middle(other.frame) + along - middle(frame)
  return Math.abs(place) <= lengthOf(own) / 2 - corner ? place : undefined
}

/** What fills its box to the corners. */
const boxes = new Set<string>(['rect', 'note', 'section', 'text'])
const known = new Map<string, number>()
/** How far in the outline of a frame is at this place of a side. For a corner that a turn has brought out, below 0. */
function deepAt(frame: Placed, side: Side, along: number): number {
  const { style, flat = frame } = frame,
    degrees = style?.degrees ?? 0,
    { width, height } = flat
  if (style === undefined || width <= 0 || height <= 0) return 0
  const { preset, outline, flipX = false, flipY = false } = style,
    isBox = outline === undefined && boxes.has(preset)
  if (isBox && degrees % 90 === 0) return 0
  const key = outline === undefined ? [preset, width, height, degrees, side, along, flipX, flipY].join(' ') : undefined
  const before = key === undefined ? undefined : known.get(key)
  if (before !== undefined) return before
  const path = isBox
    ? `M0 0L${width} 0L${width} ${height}L0 ${height}Z`
    : (shapeIn(style, width, height).silhouette ?? `M0 0L${width} 0L${width} ${height}L0 ${height}Z`)
  // From well outside straight in, as the frame sees it before it is turned.
  const out = width + height,
    edge = lengthOut({ frame, side }) / 2 + out,
    [x, y] = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] }[side] as [number, number],
    c = cosine(-degrees),
    s = sine(-degrees)
  const turned = (a: number, b: number) => [a * c - b * s, a * s + b * c] as const,
    [startX, startY] = turned(x * edge + (x === 0 ? along : 0), y * edge + (y === 0 ? along : 0)),
    far = farTo(path, [startX + width / 2, startY + height / 2], turned(-x, -y)),
    deep = Math.abs(far - out) < 0.01 ? 0 : far - out
  if (key !== undefined) {
    if (known.size >= 2000) known.clear()
    known.set(key, deep)
  }
  return deep
}

interface Line {
  readonly edge: Connector
  readonly ends: readonly FrameId[]
  readonly from: Standing | undefined
  readonly to: Standing | undefined
}
const nothing: Touches = {}
type Altered = Pick<ReadonlyMap<FrameId, unknown>, 'has' | 'size'>
/** Where the automatic ends of all lines touch their frames. After a change it looks again only at the sides near it. */
export class Ends {
  #edges: readonly Connector[] = []
  readonly #lines = new Map<string, Line>()
  readonly #sides = new Map<string, Set<Standing>>()
  readonly #touches = new Map<string, Touches>()

  of(
    edges: readonly Connector[],
    frames: ReadonlyMap<FrameId, Placed>,
    altered: Altered,
  ): (edge: Connector) => Touches {
    if (edges.length !== this.#edges.length || edges.some((edge, i) => edge !== this.#edges[i]))
      this.#look(edges, frames, altered)
    else if (altered.size > 0) this.#lookNear(frames, altered)
    this.#edges = edges
    return ({ id }) => this.#touches.get(id) ?? nothing
  }
  #look(edges: readonly Connector[], frames: ReadonlyMap<FrameId, Placed>, altered: Altered): void {
    const ids = new Set<string>(),
      changed = new Set<string>()
    for (const edge of edges) {
      ids.add(edge.id)
      if (this.#lines.get(edge.id)?.edge !== edge || (altered.size > 0 && framesOf(edge).some((id) => altered.has(id))))
        this.#stand(edge, frames, changed)
    }
    for (const [id, line] of this.#lines)
      if (!ids.has(id)) {
        this.#leave(line, changed)
        this.#lines.delete(id)
        this.#touches.delete(id)
      }
    this.#touchAt(changed)
  }
  /** The same as before with some frames elsewhere. */
  #lookNear(frames: ReadonlyMap<FrameId, Placed>, altered: Altered): void {
    const changed = new Set<string>()
    for (const { edge } of [...this.#lines.values()].filter(({ ends }) => ends.some((id) => altered.has(id))))
      this.#stand(edge, frames, changed)
    this.#touchAt(changed)
  }
  #stand(edge: Connector, frames: ReadonlyMap<FrameId, Placed>, changed: Set<string>): void {
    this.#leave(this.#lines.get(edge.id), changed)
    const line = standings(edge, frames)
    this.#lines.set(edge.id, line)
    for (const end of [line.from, line.to]) {
      if (end === undefined) continue
      const there = this.#sides.get(end.place)
      if (there === undefined) this.#sides.set(end.place, new Set([end]))
      else there.add(end)
      changed.add(end.place)
    }
  }
  #touchAt(sides: Iterable<string>): void {
    const touched = new Set<string>()
    for (const side of sides) for (const { edge } of this.#sides.get(side) ?? []) touched.add(edge.id)
    this.#touch(touched)
  }
  #leave(line: Line | undefined, changed: Set<string>): void {
    for (const end of [line?.from, line?.to]) {
      if (end === undefined) continue
      const side = end.place,
        there = this.#sides.get(side)
      there?.delete(end)
      if (there?.size === 0) this.#sides.delete(side)
      changed.add(side)
    }
  }
  #touch(ids: Iterable<string>): void {
    const places = new Map<string, ReadonlyMap<Standing, number>>()
    const placeOf = (end: Standing | undefined): number | undefined => {
      if (end === undefined) return undefined
      const side = end.place,
        there = places.get(side) ?? spread([...(this.#sides.get(side) ?? [])])
      places.set(side, there)
      return there.get(end)
    }
    const isAlone = (end: Standing) => this.#sides.get(end.place)?.size === 1
    for (const id of ids) {
      const { from, to } = this.#lines.get(id) ?? {}
      let start = placeOf(from),
        end = placeOf(to)
      if (from !== undefined && to !== undefined) {
        if (start === undefined && end !== undefined && isAlone(from)) start = facingPlace(from, to, end)
        else if (end === undefined && start !== undefined && isAlone(to)) end = facingPlace(to, from, start)
      }
      const touches = { from: touchOf(from, start), to: touchOf(to, end) }
      if (touches.from === undefined && touches.to === undefined) this.#touches.delete(id)
      else this.#touches.set(id, touches)
    }
  }
}
function touchOf(end: Standing | undefined, along = 0): Touch | undefined {
  if (end === undefined) return undefined
  const deep = deepAt(end.frame, end.side, along)
  return along === 0 && deep === 0 ? undefined : { along, deep }
}
function standings(edge: Connector, frames: ReadonlyMap<FrameId, Placed>): Line {
  const boxOf = (id: string) => frames.get(id as FrameId),
    ends = framesOf(edge),
    source = boxAt(edge.from, boxOf),
    target = boxAt(edge.to, boxOf)
  if (source === undefined || target === undefined || edge.semantic?.kind === 'message')
    return { edge, ends, from: undefined, to: undefined }
  const base = bendsFrom(source, target),
    spot = (bend: Point | undefined): Box | undefined =>
      bend && { x: bend.x + base.x, y: bend.y + base.y, width: 0, height: 0 }
  const standing = (which: Which, end: End, next: Box): Standing | undefined => {
    const frame = 'id' in end ? boxOf(end.id) : undefined
    if (frame === undefined || !('id' in end)) return undefined
    const side = end.side === 'auto' ? facing(frame, next, false) : end.side
    return {
      edge,
      which,
      frame,
      side,
      place: `${frame.id} ${side}`,
      isPlaced: end.side !== 'auto' && edge.semantic?.kind !== 'er',
      way: wayTo(frame, side, middleOf(next)),
    }
  }
  return {
    edge,
    ends,
    from: standing('from', edge.from, spot(edge.via?.[0]) ?? target),
    to: standing('to', edge.to, spot(edge.via?.at(-1)) ?? source),
  }
}
const middleOf = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
