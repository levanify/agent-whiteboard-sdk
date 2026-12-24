import { z } from 'zod'
import { listOf, type NonEmpty, record } from '../kernel/define/ids.ts'
import { placeFrom, type Touch } from '../kernel/define/place.ts'
import { isRefusal, refuse } from '../kernel/define/refusal.ts'
import { applyArrangement, arrangement, arrangementTouches, checkArrangement } from './arrangement.ts'
import { replaceBranches } from './branch-change.ts'
import { calendar } from './calendar.ts'
import {
  ancestry,
  type Board,
  type BoardReader,
  extent,
  type Frame,
  type FrameId,
  frame,
  label,
  noteOwner,
  origin,
  position,
  siblings,
  subtreeSize,
} from './frame.ts'
import { applyLane, checkLane, divider, laneTouches } from './lane.ts'
import { type Matrix, matrix } from './matrix.ts'
import { artwork, fits } from './media.ts'
import { objectId } from './spatial-index.ts'
import { style } from './style.ts'

export const create = record({ kind: z.literal('create'), item: frame, order: listOf(objectId).optional() })
export const remove = record({ kind: z.literal('remove'), item: frame })
export const relocate = record({ kind: z.literal('position'), id: objectId, before: position, after: position })
export const rename = record({ kind: z.literal('label'), id: objectId, before: label, after: label })
export const lock = record({ kind: z.literal('locked'), id: objectId, before: z.boolean(), after: z.boolean() })
export const visibility = record({ kind: z.literal('hidden'), id: objectId, before: z.boolean(), after: z.boolean() })
export const stack = record({
  kind: z.literal('stack'),
  id: objectId,
  before: listOf(objectId),
  after: listOf(objectId),
})
export const restyle = record({
  kind: z.literal('style'),
  id: objectId,
  before: style.nullable(),
  after: style.nullable(),
})
export const replaceCalendar = record({
  kind: z.literal('calendar'),
  id: objectId,
  before: calendar.nullable(),
  after: calendar.nullable(),
})
export const replaceTable = record({
  kind: z.literal('matrix'),
  id: objectId,
  before: matrix.nullable(),
  after: matrix.nullable(),
})
const dimensions = record({ width: extent, height: extent })
const noteFace = record({ width: extent, height: extent, style: style.nullable(), owner: noteOwner.nullable() })
export const reviseNote = record({ kind: z.literal('note'), id: objectId, before: noteFace, after: noteFace })
export const resize = record({ kind: z.literal('size'), id: objectId, before: dimensions, after: dimensions })
export const redraw = record({ kind: z.literal('artwork'), id: objectId, before: artwork, after: artwork })
export const change = z.discriminatedUnion('kind', [
  arrangement,
  replaceCalendar,
  replaceBranches,
  resize,
  reviseNote,
  redraw,
  divider,
  create,
  remove,
  relocate,
  rename,
  lock,
  stack,
  visibility,
  restyle,
  replaceTable,
])
export type Change = z.output<typeof change>
export function tableChange(
  state: BoardReader,
  id: string,
  transform: (before: Matrix | undefined) => z.input<typeof matrix> | undefined,
) {
  const key = objectId.safeParse(id)
  if (!key.success) return refuse('invalid', 'Supply a frame ID')
  const item = state.frames.get(key.data)
  if (item === undefined) return refuse('deleted', 'Choose an existing frame')
  const after = transform(item.matrix)
  if (after === undefined) return refuse('deleted', 'Choose an existing table, row and column')
  const next = replaceTable.safeParse({ kind: 'matrix', id, before: item.matrix ?? null, after })
  return next.success
    ? next.data
    : refuse(
        'invalid',
        'Give each row and column its own ID, each row one cell per column, and sizes above 0. A chart needs text in its labels column and numbers, not text, in its values column',
      )
}

export function locate(
  state: BoardReader,
  item: Frame,
  parent: FrameId | null,
  world: { readonly x: number; readonly y: number },
) {
  const chain = ancestry(state, parent, item.id)
  if (isRefusal(chain)) return chain
  const offset = origin(chain)
  const after = position.safeParse({
    parent,
    x: parent === item.parent && offset.x + item.x === world.x ? item.x : world.x - offset.x,
    y: parent === item.parent && offset.y + item.y === world.y ? item.y : world.y - offset.y,
  })
  if (!after.success || offset.x + after.data.x !== world.x || offset.y + after.data.y !== world.y)
    return refuse('invalid', 'Choose a position closer to the parent origin')
  const { x, y, id } = item
  return relocate.parse({ kind: 'position', id, before: { x, y, parent: item.parent }, after: after.data })
}

const stale = () => refuse('changed_since', 'Read the current frame before changing it')
export function checkFrame(state: BoardReader, edit: Change) {
  if (state.template !== undefined) return refuse('locked', 'Make an editable copy of this template first')
  if (edit.kind === 'arrange') return checkArrangement(state, edit)
  if (edit.kind === 'divider') return checkLane(state, edit)
  if (edit.kind === 'create') {
    if (edit.item.locked) return refuse('invalid', 'Create an unlocked frame')
    const parents = ancestry(state, edit.item.parent)
    if (isRefusal(parents)) return parents
    if (parents.some((parent) => parent.locked)) return refuse('locked', 'Unlock the containing frame first')
    const corner = origin(parents)
    if (subtreeSize(state, edit.item, corner.x + edit.item.x, corner.y + edit.item.y) === undefined)
      return refuse('invalid', 'Use larger frame dimensions at this position')
    if (state.frames.has(edit.item.id)) return stale()
    return undefined
  }
  const id = edit.kind === 'remove' ? edit.item.id : edit.id
  const item = state.frames.get(id)
  if (item === undefined) return refuse('deleted', 'Choose an existing frame')
  const chain = ancestry(state, item.parent)
  if (isRefusal(chain)) return chain
  if ((item.locked && edit.kind !== 'locked') || chain.some((p) => p.locked))
    return refuse('locked', 'Unlock the containing frame first')
  switch (edit.kind) {
    case 'remove':
      if (state.margin.comments.some((c) => c.at.split('/')[0] === id)) return stale()
      if (
        JSON.stringify(item) !== JSON.stringify(edit.item) ||
        state.children.has(id) ||
        Array.from(state.edges.values()).some((e) => e.from.id === id || e.to.id === id)
      )
        return stale()
      break
    case 'stack': {
      const current = siblings(state, item.parent)
      if (JSON.stringify(current) !== JSON.stringify(edit.before)) return stale()
      const others = (ids: readonly FrameId[]) => JSON.stringify(ids.filter((key) => key !== id))
      if (edit.after.length !== current.length || others(current) !== others(edit.after))
        return refuse('invalid', 'Move only the selected sibling')
      break
    }
    case 'note': {
      if (
        item.width !== edit.before.width ||
        item.height !== edit.before.height ||
        JSON.stringify(item.style ?? null) !== JSON.stringify(edit.before.style) ||
        (item.noteOwner ?? null) !== edit.before.owner
      )
        return stale()
      if (
        item.artwork !== undefined ||
        item.matrix !== undefined ||
        item.calendar !== undefined ||
        item.branches !== undefined ||
        item.entity !== undefined
      )
        return refuse('invalid', 'Use a plain frame for a sticky note')
      const offset = origin(chain)
      const { width, height } = edit.after
      if (subtreeSize(state, { ...item, width, height }, offset.x + item.x, offset.y + item.y) === undefined)
        return refuse('invalid', 'Use representable note dimensions')
      break
    }
    case 'size': {
      if (item.width !== edit.before.width || item.height !== edit.before.height) return stale()
      const offset = origin(chain)
      if (
        !fits(item.artwork, edit.after.width, edit.after.height) ||
        subtreeSize(state, { ...item, ...edit.after }, offset.x + item.x, offset.y + item.y) === undefined
      ) {
        return refuse(
          'invalid',
          'Use a representable size that fits the content, and keep the proportions of a picture',
        )
      }
      break
    }
    case 'artwork':
      if (edit.before.kind !== 'ink' || edit.after.kind !== 'ink' || !fits(edit.after, item.width, item.height)) {
        return refuse('invalid', 'Keep a nonempty stroke inside its bounds')
      }
      if (JSON.stringify(item.artwork) !== JSON.stringify(edit.before)) return stale()
      break
    case 'calendar':
    case 'branches':
    case 'matrix':
    case 'style':
      if (JSON.stringify(item[edit.kind] ?? null) !== JSON.stringify(edit.before)) return stale()
      break
    case 'hidden':
      if ((item.hidden ?? false) !== edit.before) return stale()
      break
    case 'locked':
    case 'label':
      if (item[edit.kind] !== edit.before) return stale()
      break
    case 'position': {
      if (item.parent !== edit.before.parent || item.x !== edit.before.x || item.y !== edit.before.y) return stale()
      const parents = ancestry(state, edit.after.parent, id)
      if (isRefusal(parents)) return parents
      const offset = origin(parents)
      if (subtreeSize(state, item, offset.x + edit.after.x, offset.y + edit.after.y) === undefined)
        return refuse('invalid', 'Move closer or increase frame dimensions')
      if (parents.some((p) => p.locked)) return refuse('locked', 'Unlock the new parent first')
    }
  }
  return undefined
}

export function frameTouches(state: BoardReader, edit: Change): NonEmpty<Touch> {
  if (edit.kind === 'arrange') return arrangementTouches(edit)
  if (edit.kind === 'divider') return laneTouches(state, edit)
  if ('item' in edit)
    return [
      { writes: placeFrom(edit.item.id), what: 'existence' },
      ...(edit.item.parent === null ? [] : [{ uses: placeFrom(edit.item.parent), what: 'existence' } as const]),
    ]
  const touches: Touch[] = []
  if (edit.kind === 'note')
    touches.push(
      { writes: placeFrom(edit.id + '/style'), what: 'content' },
      { writes: placeFrom(edit.id + '/size'), what: 'content' },
    )
  if (edit.kind === 'size' || edit.kind === 'note')
    touches.push({ uses: placeFrom(edit.id + '/position'), what: 'content' })
  if (edit.kind === 'stack') {
    for (const key of edit.before)
      touches.push(
        { writes: placeFrom(key + '/stack'), what: 'content' },
        { uses: placeFrom(key + '/parent'), what: 'content' },
        { uses: placeFrom(key + '/locked'), what: 'content' },
      )
  }
  const parents = new Set<FrameId>()
  for (const start of [state.frames.get(edit.id)?.parent, edit.kind === 'position' ? edit.after.parent : null]) {
    let id = start
    while (id !== undefined && id !== null && !parents.has(id)) {
      parents.add(id)
      const dependency =
        edit.kind === 'position' || edit.kind === 'size' || edit.kind === 'note' ? '/position' : '/parent'
      touches.push(
        { uses: placeFrom(id + dependency), what: 'content' },
        { uses: placeFrom(id + '/locked'), what: 'content' },
      )
      id = state.frames.get(id)?.parent
    }
  }
  if (edit.kind === 'position' && edit.before.parent !== edit.after.parent)
    touches.push({ writes: placeFrom(edit.id + '/parent'), what: 'content' })
  else touches.push({ uses: placeFrom(edit.id + '/parent'), what: 'content' })
  if (edit.kind !== 'locked') touches.push({ uses: placeFrom(edit.id + '/locked'), what: 'content' })
  return [{ writes: placeFrom(edit.id + '/' + edit.kind), what: 'content' }, ...touches]
}

/** The layers with this frame below the one that was above it, if that one is still there. */
function putBack(state: BoardReader, { id, parent }: Frame, order: readonly FrameId[]): readonly FrameId[] {
  const others = siblings(state, parent).filter((other) => other !== id),
    above = order.slice(order.indexOf(id) + 1).find((other) => others.includes(other)),
    at = above === undefined ? others.length : others.indexOf(above)
  return others.toSpliced(at, 0, id)
}

export function applyFrame(state: Board, edit: Change): Change {
  if (edit.kind === 'arrange') return applyArrangement(state, edit)
  if (edit.kind === 'divider') return applyLane(state, edit)
  if (edit.kind === 'create') {
    state.put(edit.item)
    if (edit.order !== undefined) state.restack(edit.item.parent, putBack(state, edit.item, edit.order))
    return { kind: 'remove', item: edit.item }
  }
  if (edit.kind === 'remove') {
    const order = siblings(state, edit.item.parent)
    state.remove(edit.item.id)
    return { kind: 'create', item: edit.item, order }
  }
  const item = state.frames.get(edit.id)
  if (item === undefined) throw new Error('Missing checked frame')
  if (edit.kind === 'stack') {
    state.restack(item.parent, edit.after)
    return { ...edit, before: edit.after, after: edit.before }
  }
  if (edit.kind === 'calendar' || edit.kind === 'branches' || edit.kind === 'matrix' || edit.kind === 'style') {
    const { [edit.kind]: _prior, ...rest } = item
    state.put(frame.parse(edit.after === null ? rest : { ...rest, [edit.kind]: edit.after }))
    return change.parse({ ...edit, before: edit.after, after: edit.before })
  }
  if (edit.kind === 'note') {
    const { style: _style, noteOwner: _owner, ...rest } = item
    const { width, height, style: face, owner } = edit.after
    state.put(
      frame.parse({
        ...rest,
        width,
        height,
        ...(face === null ? {} : { style: face }),
        ...(owner === null ? {} : { noteOwner: owner }),
      }),
    )
    return { ...edit, before: edit.after, after: edit.before }
  }
  if (edit.kind === 'hidden') {
    const { hidden: _hidden, ...rest } = item
    state.put(frame.parse(edit.after ? { ...rest, hidden: true } : rest))
    return { ...edit, before: edit.after, after: edit.before }
  }
  const patch = edit.kind === 'position' || edit.kind === 'size' ? edit.after : { [edit.kind]: edit.after }
  state.put(Object.freeze({ ...item, ...patch }))
  return change.parse({ ...edit, before: edit.after, after: edit.before })
}
