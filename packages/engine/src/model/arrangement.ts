import { isRefusal, refuse } from '../kernel/define/refusal.ts'
import { placeFrom, type Touch } from '../kernel/define/place.ts'
import { record, type NonEmpty } from '../kernel/define/ids.ts'
import { z } from 'zod'
import { faceBounds } from './face.ts'
import { ancestry, distance, extent, origin, subtreeSize, type Board, type BoardReader, type FrameId } from './frame.ts'
import { objectId } from './spatial-index.ts'
import { degrees } from './style.ts'

const axis = z.enum(['x', 'y'])
const mode = z.enum(['start', 'center', 'end', 'distribute'])
export const selection = record({ ids: z.array(z.string()).min(2).max(1000).readonly(), axis, mode })
const coordinates = record({ x: distance, y: distance })
const member = record({
  id: objectId,
  parent: objectId.nullable(),
  width: extent,
  height: extent,
  degrees: degrees.optional(),
  offset: coordinates.optional(),
})
const translation = record({ id: objectId, before: coordinates, after: coordinates })
export const arrangement = record({
  kind: z.literal('arrange'),
  moves: z.array(translation).min(2).max(1000).readonly(),
  members: z.array(member).readonly(),
})
type Arrangement = z.output<typeof arrangement>
const invalid = () =>
  refuse('invalid', 'Choose distinct non-overlapping groups with representable positions and enough space')
const stale = () => refuse('changed_since', 'Refresh the selected groups before arranging')

function collect(state: BoardReader, ids: readonly FrameId[]) {
  const seen = new Set<FrameId>(),
    roots = new Set(ids)
  const members = new Map<FrameId, z.output<typeof member>>(),
    groups = []
  for (const id of ids) {
    const root = state.frames.get(id)
    if (root === undefined) return refuse('deleted', 'Choose existing groups')
    const parents = ancestry(state, root.parent)
    if (isRefusal(parents)) return parents
    if (parents.some((parent) => roots.has(parent.id))) return invalid()
    const at = origin(parents)
    const x = root.x + at.x,
      y = root.y + at.y
    const bounds = faceBounds(root, x, y)
    const pending = [{ item: root, x, y }]
    for (const current of pending) {
      const { item } = current
      if (seen.has(item.id)) return invalid()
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
    for (const item of [...parents, ...pending.map((node) => node.item)]) {
      if (item.locked) return refuse('locked', 'Unlock the selected groups and their members')
      if (item.hidden) return invalid()
      members.set(
        item.id,
        member.parse({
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

export function arrange(state: BoardReader, input: z.output<typeof selection>) {
  const keys = z.array(objectId).safeParse(input.ids)
  if (!keys.success) return invalid()
  const selected = collect(state, keys.data)
  if (isRefusal(selected)) return selected
  const { axis, mode } = input
  const groups = selected.groups.map(({ root, bounds }) => {
    const start = axis === 'x' ? bounds.left : bounds.top,
      end = axis === 'x' ? bounds.right : bounds.bottom
    return { root, start, end, size: end - start }
  })
  const first = Math.min(...groups.map((group) => group.start)),
    last = Math.max(...groups.map((group) => group.end))
  const gap = (last - first - groups.reduce((total, group) => total + group.size, 0)) / (groups.length - 1)
  if (mode === 'distribute') {
    if (groups.length < 3 || gap < 0) return invalid()
    groups.sort((a, b) => (a.start !== b.start ? a.start - b.start : a.root.id < b.root.id ? -1 : 1))
  }
  const shifts = new Map<FrameId, number>()
  let cursor = first
  for (const { root, start, end, size } of groups) {
    const shift =
      mode === 'start'
        ? first - start
        : mode === 'end'
          ? last - end
          : mode === 'center'
            ? (first - start + (last - end)) / 2
            : cursor - start
    shifts.set(root.id, shift)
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
  const result = arrangement.safeParse({ kind: 'arrange', moves, members: selected.members })
  return result.success ? result.data : invalid()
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
