import { Result, Schema } from 'effect'
import { listOf, type NonEmpty, record } from '../kernel/define/ids.ts'
import { mustBe } from '../kernel/define/must-be.ts'
import { placeFrom, type Touch } from '../kernel/define/place.ts'
import { readAs } from '../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../kernel/define/refusal.ts'
import { card } from './card.ts'
import { framesOf } from './connector.ts'
import {
  ancestry,
  Board,
  type BoardReader,
  distance,
  extent,
  type Frame,
  type FrameId,
  frame,
  heldBy,
  label,
  origin,
  siblings,
  subtreeSize,
} from './frame.ts'
import { isSeated, type Kanban, kanbanOf, laid } from './kanban.ts'
import { misfit } from './restyle.ts'
import { runs } from './run.ts'
import { objectId } from './spatial-index.ts'
import { style } from './style.ts'
import { tags } from './tag.ts'

const parts = record({
  parent: Schema.optional(Schema.NullOr(objectId)),
  x: Schema.optional(distance),
  y: Schema.optional(distance),
  width: Schema.optional(extent),
  height: Schema.optional(extent),
  label: Schema.optional(label),
  card: Schema.optional(Schema.NullOr(card)),
  runs: Schema.optional(Schema.NullOr(runs)),
  style: Schema.optional(Schema.NullOr(style)),
  tags: Schema.optional(Schema.NullOr(tags)),
})
const keys = ['parent', 'x', 'y', 'width', 'height', 'label', 'runs', 'card', 'style', 'tags'] as const
type Key = (typeof keys)[number]
/** What one frame was and what it becomes. */
export const update = record({ id: objectId, before: parts, after: parts })
export const row = record({ id: objectId, order: listOf(objectId) })
export const place = record({
  id: objectId,
  row: objectId,
  above: Schema.NullOr(objectId),
  below: Schema.NullOr(objectId),
})
/**
 * Several frames that belong together, changed as one: what is new, what is gone and which parts of the rest differ.
 * In a kanban, those are only what somebody meant to change. What makes room for it is beside them, and is worked out
 * again if the kanban is not the same any more, so two people can drop a card into one column at the same moment.
 */
export const rework = record({
  kind: Schema.Literal('rework'),
  made: listOf(frame),
  gone: listOf(frame),
  moved: listOf(update),
  kanban: Schema.optional(
    record({
      /** The order that the columns, and the cards of each, were in. */
      rows: listOf(row),
      places: listOf(place),
      around: listOf(update),
    }),
  ),
  /** For frames that get another parent: which of the frames there lie right above them. The topmost come first. */
  layers: Schema.optional(listOf(record({ id: objectId, above: listOf(objectId) }))),
})
export type Rework = typeof rework.Type
type Row = typeof row.Type
type Place = typeof place.Type

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
export function differing(now: Frame, next: Frame): typeof update.Encoded | undefined {
  const changed = keys.filter((key) => !same(now[key], next[key]))
  const read = (from: Frame) => Object.fromEntries(changed.map((key) => [key, from[key] ?? null]))
  return changed.length === 0 ? undefined : { id: now.id, before: read(now), after: read(next) }
}
/** The columns of a kanban and the cards of each, in order. */
const rowsOf = ({ board, columns }: Kanban): readonly Row[] => [
  ...(board === undefined ? [] : [{ id: board.id, order: columns.map(({ frame }) => frame.id) }]),
  ...columns.map(({ frame, cards }) => ({ id: frame.id, order: cards.map((one) => one.id) })),
]
/** The rows of all kanbans that these frames are in. */
export function rowsAround(state: BoardReader, ids: Iterable<FrameId>): readonly Row[] {
  const found = new Map<FrameId, Row>()
  for (const id of ids) {
    if (found.has(id)) continue
    const kanban = kanbanOf(state, id)
    for (const one of kanban === undefined ? [] : rowsOf(kanban)) found.set(one.id, one)
  }
  return [...found.values()]
}
/** Where these frames stand, for those that did not stand there before. */
function placesOf(ids: readonly FrameId[], rows: readonly Row[], before: readonly Row[]): readonly Place[] {
  return rows.flatMap(({ id: row, order }) => {
    if (same(before.find((one) => one.id === row)?.order, order)) return []
    return order.flatMap((id, at) =>
      ids.includes(id) ? [{ id, row, above: order[at + 1] ?? null, below: order[at - 1] ?? null }] : [],
    )
  })
}
/** What has to change so that the board holds these frames. With `meant`, the others are a kanban making room. */
export function reworking(state: BoardReader, after: readonly Frame[], meant?: readonly string[]) {
  const made: Frame[] = [],
    moved: (typeof update.Encoded)[] = [],
    around: (typeof update.Encoded)[] = []
  for (const next of after) {
    const now = state.frames.get(next.id)
    if (now === undefined) made.push(next)
    else {
      const change = differing(now, next)
      if (change !== undefined) (meant === undefined || meant.includes(now.id) ? moved : around).push(change)
    }
  }
  if (made.length + moved.length === 0 && meant?.length !== 0) return refuse('invalid', 'That is how it is already')
  const next = meant && new Board('', [...state.frames.values(), ...after]),
    ids = after.filter(({ kanban, lane }) => kanban !== undefined || lane !== undefined).map(({ id }) => id)
  const rows = rowsAround(state, ids)
  const change = readAs(rework, {
    kind: 'rework',
    made,
    gone: [],
    moved,
    ...(next === undefined
      ? {}
      : {
          kanban: {
            rows,
            around,
            places: placesOf(
              after.filter(({ id }) => meant?.includes(id)).map(({ id }) => id),
              rowsAround(next, ids),
              rows,
            ),
          },
        }),
  })
  return Result.isSuccess(change)
    ? change.success
    : refuse('invalid', 'Use shorter text and positions closer to the middle')
}

const stale = () => refuse('changed_since', 'Read the current frames before changing them')
export function patched(item: Frame, after: typeof parts.Type): Frame {
  const all = Object.entries({ ...item, ...after }),
    // Null takes a part away.
    isKept = ([name, part]: readonly [string, unknown]) => part !== undefined && (part !== null || name === 'parent')
  return mustBe(frame, Object.fromEntries(all.filter(isKept)))
}

export const isAt = (item: Frame | undefined, { before }: typeof update.Type): boolean =>
  item !== undefined && keys.every((key) => before[key] === undefined || same(item[key], before[key]))
/** What a kanban decides about the frames in it, so it is not a clash if it changed. */
function withoutRoom(state: BoardReader, { x: _x, y: _y, width: _width, height, ...item }: Frame) {
  const inKanban = isSeated(state, item)
  const isSized = item.kanban !== undefined || item.lane !== undefined || item.card !== undefined
  return { inKanban, item: isSized ? item : { ...item, height } }
}
export function sameButForRoom(state: BoardReader, one: Frame, other: Frame): boolean {
  const { inKanban, item } = withoutRoom(state, one)
  return same(one, other) || (inKanban && same(item, withoutRoom(state, other).item))
}
function placed(kanban: Kanban, item: Frame, { row, above, below }: Place): Kanban {
  const put = <T>(all: readonly T[], idOf: (one: T) => FrameId, own: T): readonly T[] => {
    const others = all.filter((one) => idOf(one) !== item.id),
      next = others.findIndex((one) => idOf(one) === above),
      last = others.findIndex((one) => idOf(one) === below)
    return others.toSpliced(next >= 0 ? next : last >= 0 ? last + 1 : others.length, 0, own)
  }
  if (item.kanban === 'column' || item.lane !== undefined) {
    const own = kanban.columns.find(({ frame }) => frame.id === item.id) ?? { frame: item, cards: [] }
    return { ...kanban, columns: put(kanban.columns, ({ frame }) => frame.id, own) }
  }
  return {
    ...kanban,
    columns: kanban.columns.map((column) =>
      column.frame.id === row
        ? { ...column, cards: put(column.cards, (one) => one.id, item) }
        : { ...column, cards: column.cards.filter((one) => one.id !== item.id) },
    ),
  }
}
/** The same change on the kanban as it is now. */
function refitted(state: BoardReader, change: Rework) {
  const { made, gone, moved, kanban } = change
  if (kanban === undefined) return change
  const rows = rowsAround(
    state,
    kanban.rows.map(({ id }) => id),
  )
  if (
    same(rows, kanban.rows) &&
    gone.every((item) => same(state.frames.get(item.id), item)) &&
    [...moved, ...kanban.around].every((one) => isAt(state.frames.get(one.id), one))
  )
    return change
  const next = new Board('', [...state.frames.values()]),
    left: Frame[] = []
  for (const item of gone) {
    const now = state.frames.get(item.id)
    if (now === undefined || !sameButForRoom(state, now, item)) return stale()
    left.push(now)
    next.remove(item.id)
  }
  for (const { id, before, after } of moved) {
    const now = state.frames.get(id)
    if (now === undefined) return refuse('deleted', 'Choose an existing frame')
    if (!sameButForRoom(state, now, patched(now, before))) return stale()
    next.put(patched(now, after))
  }
  for (const item of made) next.put(item)
  const tidy = (kanban: Kanban) => {
    for (const item of laid(kanban)) next.put(item)
  }
  for (const place of kanban.places) {
    const item = next.frames.get(place.id),
      target = kanbanOf(next, place.row)
    if (item === undefined || target === undefined) return refuse('deleted', 'That column is gone')
    tidy(placed(target, item, place))
  }
  for (const { id } of kanban.rows) {
    const one = kanbanOf(next, id)
    if (one !== undefined) tidy(one)
  }
  const meant = new Set<FrameId>([...made, ...moved].map(({ id }) => id))
  const changed = (isMeant: boolean) =>
    [...next.frames.values()].flatMap((item) => {
      const now = state.frames.get(item.id)
      return now === undefined || now === item || meant.has(item.id) !== isMeant ? [] : (differing(now, item) ?? [])
    })
  return mustBe(rework, {
    ...change,
    made: made.map((item) => next.frames.get(item.id) ?? item),
    gone: left,
    moved: changed(true),
    kanban: { ...kanban, rows, around: changed(false) },
  })
}

export function checkRework(state: BoardReader, change: Rework) {
  const fit = refitted(state, change)
  if (isRefusal(fit)) return fit
  const { made, gone, kanban } = fit,
    moved = [...fit.moved, ...(kanban?.around ?? [])]
  const leaving = new Set<FrameId>(gone.map(({ id }) => id)),
    arriving = new Map<FrameId, Frame>(made.map((item) => [item.id, item]))
  if (
    arriving.size !== made.length ||
    leaving.size !== gone.length ||
    new Set(moved.map(({ id }) => id)).size !== moved.length
  )
    return refuse('invalid', 'Change each frame once')
  const parentOf = (parent: FrameId | null, id: FrameId) => {
    for (let next = parent; next !== null; ) {
      const fresh = arriving.get(next)
      if (fresh === undefined) return ancestry(state, next, id)
      next = fresh.parent
    }
    return []
  }
  for (const item of made) {
    if (state.frames.has(item.id)) return stale()
    if (item.locked) return refuse('invalid', 'Create an unlocked frame')
    const chain = parentOf(item.parent, item.id)
    if (isRefusal(chain)) return chain
    const held = heldBy(chain)
    if (held !== undefined) return held
  }
  for (const item of gone) {
    const chain = ancestry(state, item.id)
    if (isRefusal(chain)) return stale()
    const held = heldBy(chain)
    if (held !== undefined) return held
    if (
      !same(state.frames.get(item.id), item) ||
      [...(state.children.get(item.id) ?? [])].some(
        (child) => !leaving.has(child) && !moved.some(({ id }) => id === child),
      ) ||
      state.margin.comments.some((comment) => comment.at.split('/')[0] === item.id) ||
      [...state.edges.values()].some((edge) => framesOf(edge).includes(item.id))
    )
      return stale()
  }
  for (const { id, before, after } of moved) {
    const item = state.frames.get(id)
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    if (!isAt(item, { id, before, after })) return stale()
    const now = ancestry(state, id)
    if (isRefusal(now)) return now
    const next = patched(item, after),
      chain = parentOf(next.parent, id)
    if (isRefusal(chain)) return chain
    const problem = heldBy([...now, ...chain]) ?? misfit(item, next)
    if (problem !== undefined) return problem
    const at = origin(chain)
    if (subtreeSize(state, next, at.x + next.x, at.y + next.y) === undefined)
      return refuse('invalid', 'Move closer to the middle of the board')
  }
  return undefined
}

const placeOfKey: Readonly<Record<Key, string>> = {
  parent: 'parent',
  x: 'position',
  y: 'position',
  width: 'size',
  height: 'size',
  label: 'label',
  runs: 'label',
  card: 'card',
  style: 'style',
  tags: 'tags',
}
export function reworkTouches(state: BoardReader, { made, gone, moved, kanban }: Rework): NonEmpty<Touch> {
  const touches: Touch[] = []
  for (const { id, parent } of [...made, ...gone]) {
    touches.push({ writes: placeFrom(id), what: 'existence' })
    if (parent !== null) touches.push({ uses: placeFrom(parent), what: 'existence' })
  }
  const around = new Set<FrameId>()
  for (const { id, before, after } of moved) {
    // The tags of a card take room on it, so nobody tags it while it becomes a card or stops being one.
    if (after.card !== undefined && (after.card === null) !== (before.card === null))
      touches.push({ writes: placeFrom(`${id}/kind`), what: 'content' })
    const places = new Set(keys.flatMap((key) => (after[key] === undefined ? [] : placeOfKey[key])))
    for (const place of places) touches.push({ writes: placeFrom(`${id}/${place}`), what: 'content' })
    touches.push({ uses: placeFrom(`${id}/locked`), what: 'content' })
    let parent = after.parent ?? state.frames.get(id)?.parent
    while (parent !== undefined && parent !== null && !around.has(parent)) {
      around.add(parent)
      touches.push({ uses: placeFrom(`${parent}/locked`), what: 'content' })
      parent = state.frames.get(parent)?.parent
    }
  }
  const [row] = kanban?.rows ?? []
  if (row !== undefined) touches.push({ uses: placeFrom(row.id), what: 'existence' })
  const [first, ...rest] = touches
  if (first === undefined) throw new Error('Nothing to change')
  return [first, ...rest]
}

/** With so many of the frames above it, one of them is likely still there when it comes back. */
const keptAbove = 5
/** Which frames lie right above each of these, from the topmost of them down. */
export function layersOf(state: BoardReader, ids: Iterable<FrameId>): NonNullable<Rework['layers']> {
  const asked = Object.groupBy(ids, (id) => state.frames.get(id)?.parent ?? '')
  return Object.values(asked).flatMap((some = []) => {
    const [first] = some,
      parent = first === undefined ? undefined : state.frames.get(first)?.parent,
      wanted = new Set(some)
    if (parent === undefined) return []
    const order = siblings(state, parent)
    return order
      .flatMap((id, at) => (wanted.has(id) ? [{ id, above: order.slice(at + 1, at + 1 + keptAbove) }] : []))
      .reverse()
  })
}
function putInLayers(state: Board, layers: NonNullable<Rework['layers']>): void {
  const byParent = Map.groupBy(
    layers.filter(({ id }) => state.frames.has(id)),
    ({ id }) => state.frames.get(id)?.parent ?? null,
  )
  for (const [parent, some] of byParent) {
    const placed = new Set(some.map(({ id }) => id)),
      order = siblings(state, parent).filter((id) => !placed.has(id))
    for (const { id, above } of some) {
      const next = above.find((other) => order.includes(other))
      order.splice(next === undefined ? order.length : order.indexOf(next), 0, id)
    }
    state.restack(parent, order)
  }
}

export function applyRework(state: Board, change: Rework): Rework {
  const fit = refitted(state, change)
  if (isRefusal(fit)) throw new Error('Missing checked kanban')
  const { made, gone, moved, kanban, layers } = fit
  const returning =
    layers &&
    layersOf(
      state,
      [...gone, ...moved.filter(({ after }) => after.parent !== undefined)].map(({ id }) => id),
    )
  for (const { id, after } of [...moved, ...(kanban?.around ?? [])]) {
    const item = state.frames.get(id)
    if (item === undefined) throw new Error('Missing checked frame')
    state.put(patched(item, after))
  }
  for (const item of gone) state.remove(item.id)
  for (const item of made) state.put(item)
  if (layers !== undefined) putInLayers(state, layers)
  const back = (all: Rework['moved']) =>
    all.toReversed().map(({ id, before, after }) => ({ id, before: after, after: before }))
  const undone = {
    ...{ kind: 'rework' as const, made: gone, gone: made, moved: back(moved) },
    ...(returning && { layers: returning }),
  }
  if (kanban === undefined) return undone
  const rows = rowsAround(
    state,
    kanban.rows.map(({ id }) => id),
  )
  const meant = [...gone, ...moved].map(({ id }) => id)
  return { ...undone, kanban: { rows, around: back(kanban.around), places: placesOf(meant, kanban.rows, rows) } }
}

/** Which cards a card stands between. */
export function placeOf(state: BoardReader, item: Frame): Place | undefined {
  const rows = item.kanban === undefined && item.lane === undefined ? rowsAround(state, [item.id]) : []
  return placesOf([item.id], rows, [])[0]
}
/** Puts a card that comes back between the others, if there is no room for it any more. */
export function makeRoom(state: Board, item: Frame, place: Place | undefined): void {
  const kanban = place && kanbanOf(state, place.row),
    others = kanban?.columns.find(({ frame }) => frame.id === item.parent)?.cards.filter((one) => one.id !== item.id)
  if (place === undefined || kanban === undefined || others === undefined) return
  if (others.every((one) => one.y >= item.y + item.height || one.y + one.height <= item.y)) return
  for (const one of laid(placed(kanban, item, place))) state.put(one)
}
