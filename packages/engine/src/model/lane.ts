import { Schema } from 'effect'
import { type NonEmpty, record } from '../kernel/define/ids.ts'
import { placeFrom, type Touch } from '../kernel/define/place.ts'
import { mustBe } from '../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../kernel/define/refusal.ts'
import {
  ancestry,
  type Board,
  type BoardReader,
  distance,
  extent,
  type Frame,
  frame,
  heldBy,
  origin,
  subtreeSize,
} from './frame.ts'
import { objectId } from './spatial-index.ts'

const axis = Schema.Literals(['x', 'y'])
const sizes = record({ first: extent, second: extent, boundary: distance })
export const divider = record({
  kind: Schema.Literal('divider'),
  id: objectId,
  other: objectId,
  axis,
  minimum: extent,
  before: sizes,
  after: sizes,
})
export type Divider = typeof divider.Type
export const invalidLane = () =>
  refuse(
    'invalid',
    'Give the lanes in their order. They have to touch each other, be in the same frame and be equally long, and each keeps room for the minimum and for all that is in it',
  )

function containsMembers(state: BoardReader, lane: Frame) {
  for (const id of state.children.get(lane.id) ?? []) {
    const child = state.frames.get(id)
    if (
      child === undefined ||
      child.x < 0 ||
      child.y < 0 ||
      child.x + child.width > lane.width ||
      child.y + child.height > lane.height
    )
      return false
  }
  return true
}

function resized(first: Frame, second: Frame, edit: Divider) {
  const horizontal = edit.axis === 'x'
  return [
    Object.freeze(horizontal ? { ...first, width: edit.after.first } : { ...first, height: edit.after.first }),
    Object.freeze(
      horizontal
        ? { ...second, x: edit.after.boundary, width: edit.after.second }
        : { ...second, y: edit.after.boundary, height: edit.after.second },
    ),
  ] as const
}

export function checkLane(state: BoardReader, edit: Divider) {
  const first = state.frames.get(edit.id),
    second = state.frames.get(edit.other)
  if (first === undefined || second === undefined) return refuse('deleted', 'Choose existing lanes')
  if (first.artwork !== undefined || second.artwork !== undefined) return invalidLane()
  const parents = ancestry(state, first.parent)
  if (isRefusal(parents)) return parents
  const held = heldBy([...parents, first, second])
  if (held !== undefined) return held
  const { axis, minimum, before, after } = edit
  const size = axis === 'x' ? 'width' : 'height'
  const cross = axis === 'x' ? 'y' : 'x'
  const span = axis === 'x' ? 'height' : 'width'
  if (first[size] !== before.first || second[size] !== before.second || second[axis] !== before.boundary)
    return refuse('changed_since', 'Read the current divider')
  if (
    first.id === second.id ||
    first.parent !== second.parent ||
    first[cross] !== second[cross] ||
    first[span] !== second[span]
  )
    return invalidLane()
  if (before.boundary + before.second !== after.boundary + after.second) return invalidLane()
  for (const part of [before, after]) {
    if (first[axis] + part.first !== part.boundary || part.first < minimum || part.second < minimum)
      return invalidLane()
  }
  if (!containsMembers(state, first) || !containsMembers(state, second)) return invalidLane()
  const offset = origin(parents)
  for (const lane of resized(first, second, edit)) {
    if (!containsMembers(state, lane) || subtreeSize(state, lane, offset.x + lane.x, offset.y + lane.y) === undefined)
      return invalidLane()
  }
  return undefined
}

export function laneTouches(state: BoardReader, edit: Divider): NonEmpty<Touch> {
  const touches: Touch[] = [{ writes: placeFrom(edit.other + '/position'), what: 'content' }]
  for (const id of [edit.id, edit.other]) {
    touches.push(
      { writes: placeFrom(id + '/size'), what: 'content' },
      { uses: placeFrom(id + '/locked'), what: 'content' },
    )
    for (const child of state.children.get(id) ?? []) {
      touches.push(
        { uses: placeFrom(child + '/position'), what: 'content' },
        { uses: placeFrom(child + '/size'), what: 'content' },
      )
    }
  }
  let parent = state.frames.get(edit.id)?.parent
  while (parent !== undefined && parent !== null) {
    touches.push(
      { uses: placeFrom(parent + '/position'), what: 'content' },
      { uses: placeFrom(parent + '/locked'), what: 'content' },
    )
    parent = state.frames.get(parent)?.parent
  }
  return [{ uses: placeFrom(edit.id + '/position'), what: 'content' }, ...touches]
}

export function applyLane(state: Board, edit: Divider): Divider {
  const first = state.frames.get(edit.id),
    second = state.frames.get(edit.other)
  if (first === undefined || second === undefined) throw new Error('Missing checked lanes')
  for (const lane of resized(first, second, edit)) state.put(mustBe(frame, lane))
  return { ...edit, before: edit.after, after: edit.before }
}
