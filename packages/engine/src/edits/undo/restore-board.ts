import { Schema } from 'effect'
import { Comment } from '../../drawing/model/margin.ts'
import { readBoard, saveBoard } from '../../file/snapshot.ts'
import type { StoredEdit } from '../../kernel/changes/change.ts'
import { defineInverse, type Inverse, undoWith } from '../../kernel/define/edit.ts'
import { listOf, type NonEmpty, record, some } from '../../kernel/define/ids.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { placeFrom, type Touch } from '../../kernel/define/place.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { background } from '../../model/background.ts'
import { connector, edgeId } from '../../model/connector.ts'
import { Board, type BoardReader, type Frame, frame } from '../../model/frame.ts'
import { objectId } from '../../model/spatial-index.ts'
import { theme } from '../../model/theme.ts'

export const boardDifference = record({
  frames: listOf(record({ before: Schema.NullOr(frame), after: Schema.NullOr(frame) })),
  edges: listOf(record({ before: Schema.NullOr(connector), after: Schema.NullOr(connector) })),
  comments: listOf(record({ before: Schema.NullOr(Comment), after: Schema.NullOr(Comment) })),
  /** All frames and all connectors from back to front, where the ones above do not say it by themselves. */
  order: Schema.optional(record({ before: listOf(objectId), after: listOf(objectId) })),
  lines: Schema.optional(record({ before: listOf(edgeId), after: listOf(edgeId) })),
  theme: Schema.optional(record({ before: Schema.NullOr(theme), after: Schema.NullOr(theme) })),
  background: Schema.optional(record({ before: Schema.NullOr(background), after: Schema.NullOr(background) })),
})
type Change = typeof boardDifference.Type
interface Swap<T> {
  readonly before: T | null
  readonly after: T | null
}
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

function swaps<T extends { readonly id: string }>(from: ReadonlyMap<string, T>, to: ReadonlyMap<string, T>) {
  const result: Swap<T>[] = []
  for (const [id, before] of from) {
    const after = to.get(id) ?? null
    if (!same(before, after)) result.push({ before, after })
  }
  for (const [id, after] of to) if (!from.has(id)) result.push({ before: null, after })
  return result
}
function swapped<T extends { readonly id: string }>(now: ReadonlyMap<string, T>, list: readonly Swap<T>[]) {
  const next = new Map(now)
  for (const { before, after } of list) {
    if (after !== null) next.set(after.id, after)
    else if (before !== null) next.delete(before.id)
  }
  return next
}
const turned = <T>(list: readonly Swap<T>[]): readonly Swap<T>[] =>
  list.map(({ before, after }) => ({ before: after, after: before }))

type Named<Id> = ReadonlyMap<Id, { readonly id: string }>
/** Both orders, unless putting in and taking out alone leads from each to the other. */
function orders<Id extends string>(from: Named<Id>, to: Named<Id>, list: readonly Swap<{ readonly id: string }>[]) {
  const before = [...from.keys()],
    after = [...to.keys()]
  const isPlain = same([...swapped(from, list).keys()], after) && same([...swapped(to, turned(list)).keys()], before)
  return isPlain ? undefined : { before, after }
}
/** What people think of a frame is theirs, so it stays as it is now, like what they wrote about it. */
function withReactionsOf(now: Frame | undefined, then: Frame): Frame {
  if (now === undefined || same(now.reactions, then.reactions)) return then
  const { reactions: _then, ...rest } = then
  return mustBe(frame, now.reactions === undefined ? rest : { ...rest, reactions: now.reactions })
}

/**
 * Makes one board into another in one step that holds only what differs.
 * Comments and reactions stay as they are now. They come and go only together with their frame or line.
 */
export function boardSwap(from: BoardReader, to: BoardReader): StoredEdit | undefined {
  const recorded = differenceOf(from, to)
  return recorded && { edit: 'restoreBoard', version: 1, recorded }
}
export function differenceOf(from: BoardReader, to: BoardReader): Change | undefined {
  const kept = new Map([...to.frames].map(([id, item]) => [id, withReactionsOf(from.frames.get(id), item)]))
  const frames = swaps(from.frames, kept),
    edges = swaps(from.edges, to.edges)
  const on = (state: BoardReader, other: BoardReader) =>
    state.margin.comments.filter((comment) => other.addressOf(comment.at) === undefined)
  const gone = on(from, to),
    known = new Set(from.margin.comments.map((comment) => comment.id))
  const comments = [
    ...gone.map((before) => ({ before, after: null })),
    ...on(to, from)
      .filter((comment) => !known.has(comment.id))
      .map((after) => ({ before: null, after })),
  ]
  const order = orders(from.frames, kept, frames),
    lines = orders(from.edges, to.edges, edges),
    dress = same(from.theme, to.theme) ? undefined : { before: from.theme ?? null, after: to.theme ?? null },
    paint = same(from.background, to.background)
      ? undefined
      : { before: from.background ?? null, after: to.background ?? null }
  if (frames.length + edges.length === 0 && (order ?? lines ?? dress ?? paint) === undefined) return undefined
  return mustBe(boardDifference, {
    ...{ frames, edges, comments },
    ...(order && { order }),
    ...(lines && { lines }),
    ...(dress && { theme: dress }),
    ...(paint && { background: paint }),
  })
}

function withNewer<Id>(order: readonly Id[], now: ReadonlyMap<Id, unknown>): readonly Id[] {
  const listed = new Set(order)
  return [...order, ...[...now.keys()].filter((id) => !listed.has(id))]
}

function check(state: BoardReader, { frames, edges, comments, theme, background }: Change) {
  if (state.template !== undefined) return refuse('locked', 'Make an editable copy of this template first')
  const stale = () => refuse('changed_since', 'The board has changed since. Look at it again first')
  const isNow = <T extends { readonly id: string }>(now: ReadonlyMap<string, T>, list: readonly Swap<T>[]) =>
    list.every(({ before, after }) => same(now.get((before ?? after)?.id ?? '') ?? null, before))
  const said = new Map(state.margin.comments.map((comment) => [comment.id, comment]))
  if (theme !== undefined && !same(state.theme ?? null, theme.before)) return stale()
  if (background !== undefined && !same(state.background ?? null, background.before)) return stale()
  if (!isNow(state.frames, frames) || !isNow(state.edges, edges) || !isNow(said, comments)) return stale()
  const board = new Board(
    state.title,
    [...swapped(state.frames, frames).values()],
    [...swapped(said, comments).values()],
  )
  for (const edge of swapped(state.edges, edges).values()) board.connect(edge)
  return isRefusal(readBoard(saveBoard(board))) ? stale() : undefined
}
function touches(_state: BoardReader, { frames, edges, order, lines, theme, background }: Change): NonEmpty<Touch> {
  const all: Touch[] = [...frames, ...edges].map(({ before, after }) => ({
    writes: placeFrom((before ?? after)?.id ?? ''),
    what: before === null || after === null ? 'existence' : 'content',
  }))
  for (const id of [...(order?.after ?? []), ...(lines?.after ?? [])])
    all.push({ writes: placeFrom(`${id}/stack`), what: 'content' })
  if (theme !== undefined) all.push({ writes: placeFrom('theme'), what: 'content' })
  if (background !== undefined) all.push({ writes: placeFrom('background'), what: 'content' })
  const found = some(all)
  if (found === undefined) throw new Error('Missing checked difference')
  return found
}

export const boardChange = Object.freeze({
  version: 1,
  refuses: ['locked', 'changed_since'] as const,
  check,
  touches,
  apply: (state: Board, { frames, edges, comments, order, lines, theme, background }: Change) => {
    if (theme !== undefined) state.dress(theme.after ?? undefined)
    if (background !== undefined) state.paint(background.after ?? undefined)
    for (const { before, after } of edges) if (after === null && before !== null) state.disconnect(before.id)
    for (const { before, after } of frames) {
      if (after !== null) state.put(after)
      else if (before !== null) state.remove(before.id)
    }
    for (const { after } of edges) if (after !== null) state.connect(after)
    for (const { before, after } of comments) {
      const id = (before ?? after)?.id
      if (id !== undefined) state.margin.put(id, after ?? undefined)
    }
    if (order !== undefined) {
      // A frame that is taken out and put in again is in front of all others. Newer ones stay in front.
      for (const id of withNewer(order.after, state.frames)) {
        const item = state.frames.get(id)
        if (item === undefined) continue
        state.remove(id)
        state.put(item)
      }
    }
    if (lines !== undefined)
      for (const id of withNewer(lines.after, state.edges)) {
        const edge = state.edges.get(id)
        if (edge === undefined) continue
        state.disconnect(id)
        state.connect(edge)
      }
    return undoWith(restoreBoard, {
      frames: turned(frames),
      edges: turned(edges),
      comments: turned(comments),
      ...(order === undefined ? {} : { order: { before: order.after, after: order.before } }),
      ...(lines === undefined ? {} : { lines: { before: lines.after, after: lines.before } }),
      ...(theme === undefined ? {} : { theme: { before: theme.after, after: theme.before } }),
      ...(background === undefined ? {} : { background: { before: background.after, after: background.before } }),
    })
  },
})
export const restoreBoard: Inverse<BoardReader, Board, 'restoreBoard', Change> = defineInverse<BoardReader, Board>()({
  ...boardChange,
  name: 'restoreBoard',
  stored: boardDifference,
})
