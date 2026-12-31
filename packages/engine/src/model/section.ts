import { Result, Schema } from 'effect'
import { listOf, record } from '../kernel/define/ids.ts'
import { mustBe } from '../kernel/define/must-be.ts'
import { ifReads, readAs } from '../kernel/define/read-as.ts'
import { type Refusal, refuse } from '../kernel/define/refusal.ts'
import { branchBox, mapNodes } from '../layout/mind-map.ts'
import { paintBounds } from './face.ts'
import { type Board, type BoardReader, called, distance, extent, type Frame, type FrameId } from './frame.ts'
import { isSeated, kanbanOf } from './kanban.ts'
import { objectId } from './spatial-index.ts'
import type { Region } from './viewport.ts'

/** The space between the side of a section and what is in it. */
export const sectionRoom = 32
/** A section that grows by itself does so when something is nearer to its side than this. */
const nearSide = 24

/** How many times as wide as high. */
export const sectionProportions = {
  '16:9': 16 / 9,
  '4:3': 4 / 3,
  '1:1': 1,
  A4: 1 / Math.SQRT2,
  'A4 landscape': Math.SQRT2,
}
export type SectionProportions = keyof typeof sectionProportions
export const proportionNames = Object.keys(sectionProportions) as [SectionProportions, ...SectionProportions[]]

const box = record({ x: distance, y: distance, width: extent, height: extent })
type Box = typeof box.Type
const point = record({ x: distance, y: distance })
/**
 * Another box for a frame, while all that is in it stays where it is on the board.
 * `grow` makes it only larger, whatever size it has by then, so that two people can put something near its sides at
 * the same moment. `back` undoes that, unless the frame has another size by then, and keeps the room that things
 * need which were not the `cause`.
 */
export const fit = record({
  kind: Schema.Literal('fit'),
  id: objectId,
  before: box,
  after: box,
  how: Schema.optional(Schema.Literals(['grow', 'back'])),
  /** What was too near to the sides. */
  cause: Schema.optional(listOf(objectId)),
  /** Places that would not come out the same when they are worked out, because of rounding. */
  exact: Schema.optional(listOf(record({ id: objectId, before: point, after: point }))),
})
export type Fit = typeof fit.Type

const boxOf = ({ x, y, width, height }: Box): Box => ({ x, y, width, height })
const isSame = (a: Box, b: Box): boolean => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
const joined = (a: Region, b: Region): Region => ({
  left: Math.min(a.left, b.left),
  top: Math.min(a.top, b.top),
  right: Math.max(a.right, b.right),
  bottom: Math.max(a.bottom, b.bottom),
})
const sidesOf = ({ x, y, width, height }: Box): Region => ({ left: x, top: y, right: x + width, bottom: y + height })

/** A frame as it is drawn. The branches of a mind map stand beside it. */
const drawnAt = (item: Frame, x: number, y: number): Region =>
  mapNodes({ ...item, x, y }).reduce<Region>((all, node) => joined(all, branchBox(node)), paintBounds(item, x, y))
/** All that shows of a frame and of what is in it, with its corner at this point. */
export function reachOf(state: BoardReader, item: Frame, x: number, y: number): Region {
  let reach = drawnAt(item, x, y)
  const pending = [{ item, x, y }]
  for (const now of pending) {
    if (now.item.clip) continue
    for (const id of state.children.get(now.item.id) ?? []) {
      const child = state.frames.get(id)
      if (child === undefined || child.hidden === true) continue
      const at = { item: child, x: now.x + child.x, y: now.y + child.y }
      reach = joined(reach, drawnAt(child, at.x, at.y))
      pending.push(at)
    }
  }
  return reach
}
/** What the contents of a frame need, measured from its own corner. */
export function contentsOf(
  state: BoardReader,
  { id }: Pick<Frame, 'id'>,
  without: readonly FrameId[] = [],
): Region | undefined {
  let reach: Region | undefined
  for (const one of state.children.get(id) ?? []) {
    if (without.includes(one)) continue
    const child = state.frames.get(one)
    if (child === undefined || child.hidden === true) continue
    const own = reachOf(state, child, child.x, child.y)
    reach = reach === undefined ? own : joined(reach, own)
  }
  return reach
}
const isTurned = ({ style }: Frame): boolean => (style?.degrees ?? 0) !== 0

/** Why a frame cannot follow the size of its contents, if it cannot. */
export function notFitting(state: BoardReader, item: Frame): Refusal<'invalid'> | undefined {
  if (item.kanban !== undefined || item.lane !== undefined || kanbanOf(state, item.id) !== undefined)
    return refuse(
      'invalid',
      `${called(item)} belongs to a kanban or to swimlanes, which find their sizes by themselves`,
    )
  if (isSeated(state, item))
    return refuse('invalid', `${called(item)} is in a column of a kanban, which gives it its size`)
  if (
    item.artwork !== undefined ||
    item.matrix !== undefined ||
    item.calendar !== undefined ||
    item.branches !== undefined
  )
    return refuse('invalid', `${called(item)} holds something of its own size. Choose a section`)
  if (isTurned(item)) return refuse('invalid', `${called(item)} is turned. Set its degrees to 0 first`)
  return undefined
}

/** The box with this much space around its contents. */
export function fitted(state: BoardReader, item: Frame, room: number): Box | undefined {
  const needs = contentsOf(state, item)
  if (needs === undefined) return undefined
  const left = Math.floor(needs.left - room),
    top = Math.floor(needs.top - room)
  return ifReads(box, {
    x: item.x + left,
    y: item.y + top,
    width: Math.ceil(needs.right + room) - left,
    height: Math.ceil(needs.bottom + room) - top,
  })
}
/** The box with more space on each side where its contents are too near, or nothing if there is room everywhere. */
function roomier({ x, y, width, height }: Box, needs: Region, room: number, near: number): Box | undefined {
  const left = needs.left < near ? Math.min(0, Math.floor(needs.left - room)) : 0,
    top = needs.top < near ? Math.min(0, Math.floor(needs.top - room)) : 0,
    right = width - needs.right < near ? Math.max(width, Math.ceil(needs.right + room)) : width,
    bottom = height - needs.bottom < near ? Math.max(height, Math.ceil(needs.bottom + room)) : height
  if (left === 0 && top === 0 && right === width && bottom === height) return undefined
  return ifReads(box, { x: x + left, y: y + top, width: right - left, height: bottom - top })
}
export function grown(state: BoardReader, item: Frame, room = sectionRoom, near = nearSide): Box | undefined {
  const needs = contentsOf(state, item)
  return needs && roomier(item, needs, room, near)
}
/** The frames in this one that are too near to its sides. */
const nearSides = (state: BoardReader, item: Frame): readonly FrameId[] =>
  [...(state.children.get(item.id) ?? [])].filter((id) => {
    const child = state.frames.get(id)
    if (child === undefined || child.hidden === true) return false
    return roomier(item, reachOf(state, child, child.x, child.y), sectionRoom, nearSide) !== undefined
  })
export const fitting = (item: Frame, after: Box, how?: Fit['how']) =>
  mustBe(fit, { kind: 'fit', id: item.id, before: boxOf(item), after, ...(how && { how }) })

const inEighths = (n: number): number => Math.round(n * 8) / 8
/** A frame with these proportions: as wide as it is, or wider if its contents need that. */
export function proportioned(state: BoardReader, item: Frame, name: SectionProportions): Pick<Box, 'width' | 'height'> {
  const ratio = sectionProportions[name],
    needs = contentsOf(state, item),
    least = needs && Math.max(needs.right + nearSide, (needs.bottom + nearSide) * ratio),
    width = inEighths(Math.max(item.width, least ?? 0))
  return { width: mustBe(extent, width), height: mustBe(extent, inEighths(width / ratio)) }
}

function boxAfter(state: BoardReader, item: Frame, { before, after, how, cause }: Fit): Box {
  if (how === undefined) return after
  // It may have been moved in the meantime, or have grown already for somebody else.
  const now = sidesOf(item),
    was = sidesOf(before),
    hasGrown = now.left <= was.left && now.top <= was.top && now.right >= was.right && now.bottom >= was.bottom,
    meant = hasGrown ? after : { ...after, x: after.x + item.x - before.x, y: after.y + item.y - before.y }
  if (how === 'back') {
    if (item.width !== before.width || item.height !== before.height) return boxOf(item)
    const less = mustBe(box, meant),
      others = contentsOf(state, item, cause),
      x = item.x - less.x,
      y = item.y - less.y
    if (others === undefined) return less
    const needs = { left: others.left + x, top: others.top + y, right: others.right + x, bottom: others.bottom + y }
    return roomier(less, needs, sectionRoom, nearSide) ?? less
  }
  const { left, top, right, bottom } = joined(now, sidesOf(mustBe(box, meant)))
  return mustBe(box, { x: left, y: top, width: right - left, height: bottom - top })
}
export function checkFit(state: BoardReader, item: Frame, edit: Fit) {
  if (edit.how === undefined && !isSame(item, edit.before))
    return refuse('changed_since', 'Read the current frame before changing it')
  const to = boxAfter(state, item, edit)
  for (const id of state.children.get(item.id) ?? []) {
    const child = state.frames.get(id)
    if (
      child !== undefined &&
      Result.isFailure(readAs(point, { x: child.x + item.x - to.x, y: child.y + item.y - to.y }))
    )
      return refuse('invalid', 'Choose a size closer to what is in it')
  }
  return undefined
}
export function applyFit(state: Board, item: Frame, edit: Fit): Fit {
  const to = boxAfter(state, item, edit),
    cause = edit.how === 'grow' ? nearSides(state, item) : [],
    exact = new Map(edit.exact?.map((one) => [one.id, one])),
    back: NonNullable<Fit['exact']>[number][] = []
  if (to.x !== item.x || to.y !== item.y)
    for (const id of state.children.get(item.id) ?? []) {
      const child = state.frames.get(id)
      if (child === undefined) continue
      const known = exact.get(id),
        before = { x: child.x, y: child.y },
        worked = mustBe(point, { x: child.x + item.x - to.x, y: child.y + item.y - to.y }),
        after = known !== undefined && known.before.x === child.x && known.before.y === child.y ? known.after : worked
      if (after.x + to.x - item.x !== child.x || after.y + to.y - item.y !== child.y)
        back.push({ id, before: after, after: before })
      state.put(Object.freeze({ ...child, ...after }))
    }
  state.put(Object.freeze({ ...item, ...to }))
  return mustBe(fit, {
    kind: 'fit',
    id: item.id,
    before: to,
    after: boxOf(item),
    ...(edit.how === undefined ? {} : { how: edit.how === 'grow' ? 'back' : 'grow' }),
    ...(cause.length === 0 ? {} : { cause }),
    ...(back.length === 0 ? {} : { exact: back }),
  })
}

/** The frames around these that grow by themselves, the innermost first. */
export function growingAround(state: BoardReader, ids: Iterable<string>): readonly FrameId[] {
  const depths = new Map<FrameId, number>(),
    known = new Set<FrameId>()
  for (const key of ids) {
    const above: Frame[] = []
    for (let up = state.frames.get(key as FrameId); up !== undefined && !known.has(up.id); ) {
      known.add(up.id)
      above.push(up)
      up = up.parent === null ? undefined : state.frames.get(up.parent)
    }
    for (const one of above) if (one.grows === true) depths.set(one.id, depthOf(state, one))
  }
  return [...depths].sort(([, a], [, b]) => b - a).map(([id]) => id)
}
function depthOf(state: BoardReader, item: Frame): number {
  let depth = 0
  for (let up = item.parent; up !== null; up = state.frames.get(up)?.parent ?? null) depth++
  return depth
}
