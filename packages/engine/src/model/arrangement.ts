import { Result, Schema } from 'effect'
import { type NonEmpty, record } from '../kernel/define/ids.ts'
import { mustBe } from '../kernel/define/must-be.ts'
import { placeFrom, type Touch } from '../kernel/define/place.ts'
import { readAs } from '../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../kernel/define/refusal.ts'
import { faceBounds } from './face.ts'
import {
  ancestry,
  type Board,
  type BoardReader,
  called,
  distance,
  extent,
  type Frame,
  type FrameId,
  heldBy,
  origin,
  subtreeSize,
} from './frame.ts'
import { isSeated } from './kanban.ts'
import { objectId } from './spatial-index.ts'
import { degrees } from './style.ts'

const axis = Schema.Literals(['x', 'y'])
const mode = Schema.Literals(['start', 'center', 'end', 'distribute'])
export const selection = record({
  ids: Schema.Array(Schema.String).check(Schema.isMinLength(2), Schema.isMaxLength(1000)).annotate({ readOnly: true }),
  axis,
  mode,
})
const coordinates = record({ x: distance, y: distance })
const member = record({
  id: objectId,
  parent: Schema.NullOr(objectId),
  width: extent,
  height: extent,
  degrees: Schema.optional(degrees),
  offset: Schema.optional(coordinates),
})
const translation = record({ id: objectId, before: coordinates, after: coordinates })
export const arrangement = record({
  kind: Schema.Literal('arrange'),
  moves: Schema.Array(translation).check(Schema.isMinLength(2), Schema.isMaxLength(1000)).annotate({ readOnly: true }),
  members: Schema.Array(member).annotate({ readOnly: true }),
})
type Arrangement = typeof arrangement.Type
const twice = () => refuse('invalid', 'Choose each frame once, and leave out what is inside another one of them')
const invalid = () => refuse('invalid', 'Arrange these frames closer to the middle of the board')
const stale = () => refuse('changed_since', 'Refresh the selected groups before arranging')

function collect(state: BoardReader, ids: readonly FrameId[]) {
  const seen = new Set<FrameId>(),
    roots = new Set(ids)
  const members = new Map<FrameId, typeof member.Type>(),
    groups = []
  for (const id of ids) {
    const root = state.frames.get(id)
    if (root === undefined) return refuse('deleted', `There is no frame ${id}`)
    const parents = ancestry(state, root.parent)
    if (isRefusal(parents)) return parents
    if (parents.some((parent) => roots.has(parent.id))) return twice()
    const at = origin(parents)
    const x = root.x + at.x,
      y = root.y + at.y
    const bounds = faceBounds(root, x, y)
    const pending = [{ item: root, x, y }]
    for (const current of pending) {
      const { item } = current
      if (seen.has(item.id)) return twice()
      seen.add(item.id)
      const box = faceBounds(item, current.x, current.y)
      bounds.left = Math.min(bounds.left, box.left)
      bounds.top = Math.min(bounds.top, box.top)
      bounds.right = Math.max(bounds.right, box.right)
      bounds.bottom = Math.max(bounds.bottom, box.bottom)
      for (const child of state.children.get(item.id) ?? []) {
        const nested = state.frames.get(child)
        if (nested === undefined) return stale()
        pending.push({ item: nested, x: current.x + nested.x, y: current.y + nested.y })
      }
    }
    const all = [...parents, ...pending.map((node) => node.item)],
      held = heldBy(all)
    if (held !== undefined) return held
    for (const item of all) {
      if (item.hidden) return refuse('invalid', `${called(item)} is hidden. Show it first, or leave it out`)
      members.set(
        item.id,
        mustBe(member, {
          id: item.id,
          parent: item.parent,
          width: item.width,
          height: item.height,
          degrees: item.style?.degrees,
          offset: item === root ? undefined : { x: item.x, y: item.y },
        }),
      )
    }
    groups.push({ root, at, bounds })
  }
  return { groups, members: Array.from(members.values()) }
}

/** Frames of one group keep their places to each other, unless they are all that is arranged. */
function together<T extends { readonly root: Frame }>(roots: readonly T[]): readonly (readonly T[])[] {
  const units = Object.values(Object.groupBy(roots, ({ root }) => root.group ?? root.id)).map((unit) => unit ?? [])
  return units.length === 1 ? roots.map((root) => [root]) : units
}
const frameIds = Schema.Array(objectId)
export function arrange(state: BoardReader, input: typeof selection.Type) {
  const keys = readAs(frameIds, input.ids)
  if (Result.isFailure(keys)) return refuse('invalid', 'Use the IDs of frames, b_...')
  const selected = collect(state, keys.success)
  if (isRefusal(selected)) return selected
  if (selected.groups.some(({ root }) => isSeated(state, root)))
    return refuse('invalid', 'A kanban gives its columns and cards their places. Leave them out, or use moveCard')
  const { axis, mode } = input
  const groups = together(selected.groups).map((members) => {
    const start = Math.min(...members.map(({ bounds }) => (axis === 'x' ? bounds.left : bounds.top))),
      end = Math.max(...members.map(({ bounds }) => (axis === 'x' ? bounds.right : bounds.bottom)))
    return { key: members[0]?.root.id ?? '', roots: members.map(({ root }) => root.id), start, end, size: end - start }
  })
  const first = Math.min(...groups.map((group) => group.start)),
    last = Math.max(...groups.map((group) => group.end))
  const gap = (last - first - groups.reduce((total, group) => total + group.size, 0)) / (groups.length - 1)
  if (mode === 'distribute') {
    if (groups.length < 3 || gap < 0)
      return refuse('invalid', 'To distribute, choose at least three frames or groups with room between them')
    groups.sort((a, b) => (a.start !== b.start ? a.start - b.start : a.key < b.key ? -1 : 1))
  }
  const shifts = new Map<FrameId, number>()
  let cursor = first
  for (const { roots, start, end, size } of groups) {
    const shift =
      mode === 'start'
        ? first - start
        : mode === 'end'
          ? last - end
          : mode === 'center'
            ? (first - start + (last - end)) / 2
            : cursor - start
    for (const id of roots) shifts.set(id, shift)
    cursor += size + gap
  }
  const moves = []
  for (const { root, at } of selected.groups) {
    const before = { x: root.x, y: root.y }
    const delta = shifts.get(root.id) ?? 0
    const target = root[axis] + delta
    if (delta !== 0 && (target === root[axis] || at[axis] + target === at[axis] + root[axis])) return invalid()
    moves.push({ id: root.id, before, after: { ...before, [axis]: target } })
  }
  const result = readAs(arrangement, { kind: 'arrange', moves, members: selected.members })
  return Result.isSuccess(result) ? result.success : invalid()
}

export function checkArrangement(state: BoardReader, edit: Arrangement) {
  const selected = collect(
    state,
    edit.moves.map((move) => move.id),
  )
  if (isRefusal(selected)) return selected
  if (JSON.stringify(selected.members) !== JSON.stringify(edit.members)) return stale()
  for (const [index, { root, at }] of selected.groups.entries()) {
    const move = edit.moves[index]
    if (move === undefined || root.x !== move.before.x || root.y !== move.before.y) return stale()
    if (subtreeSize(state, root, at.x + move.after.x, at.y + move.after.y) === undefined) return invalid()
  }
  return undefined
}

export function arrangementTouches(edit: Arrangement): NonEmpty<Touch> {
  const first = edit.moves[0]
  if (first === undefined) throw new Error('Missing arrangement root')
  const touches: Touch[] = []
  for (const item of edit.members) {
    for (const field of ['parent', 'locked', 'hidden', 'style', 'size'])
      touches.push({ uses: placeFrom(item.id + '/' + field), what: 'content' })
    if (item.offset !== undefined) touches.push({ uses: placeFrom(item.id + '/position'), what: 'content' })
  }
  for (const move of edit.moves.slice(1)) touches.push({ writes: placeFrom(move.id + '/position'), what: 'content' })
  return [{ writes: placeFrom(first.id + '/position'), what: 'content' }, ...touches]
}

export function applyArrangement(state: Board, edit: Arrangement): Arrangement {
  const moves = edit.moves.map((move) => {
    const item = state.frames.get(move.id)
    if (item === undefined) throw new Error('Missing checked group')
    state.put(Object.freeze({ ...item, ...move.after }))
    return { id: move.id, before: move.after, after: move.before }
  })
  return { ...edit, moves }
}
