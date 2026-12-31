import { Schema } from 'effect'
import { defineInverse, type Inverse, undoWith } from '../../kernel/define/edit.ts'
import { listOf, type NonEmpty, record } from '../../kernel/define/ids.ts'
import { placeFrom, type Touch } from '../../kernel/define/place.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { framesOf } from '../../model/connector.ts'
import { ancestry, type Board, type BoardReader, frame, heldBy, origin, subtreeSize } from '../../model/frame.ts'
import { checkRelocations, relocate, relocations, relocationTouches } from '../../model/relocation.ts'
import { isAt, patched, update } from '../../model/rework.ts'
import { edgesChange, patches } from './restore-connectors.ts'

function checkRooms(state: BoardReader, rooms: Rooms) {
  if (new Set(rooms.map(({ id }) => id)).size !== rooms.length) return refuse('invalid', 'Change each lane once')
  for (const room of rooms) {
    const chain = ancestry(state, room.id)
    if (isRefusal(chain)) return chain
    const held = heldBy(chain)
    if (held !== undefined) return held
    if (!isAt(state.frames.get(room.id), room))
      return refuse('changed_since', 'These lanes have changed. Read them again first')
  }
  return undefined
}
function checkNames(state: BoardReader, { insert, frames }: Names) {
  const stale = refuse('changed_since', 'Somebody has changed the names of these groups since')
  if (new Set(frames.map(({ id }) => id)).size !== frames.length) return refuse('invalid', 'Give each name its own ID')
  for (const item of frames) {
    const chain = ancestry(state, item.parent)
    if (isRefusal(chain)) return chain
    const held = heldBy(insert ? chain : [...chain, item]),
      at = origin(chain),
      now = state.frames.get(item.id)
    if (held !== undefined) return held
    if (insert) {
      if (now !== undefined) return refuse('invalid', `The ID ${item.id} is taken. Use a new one`)
      if (item.locked || subtreeSize(state, item, at.x + item.x, at.y + item.y) === undefined)
        return refuse('invalid', 'Lay these frames out closer to the middle of the board')
    } else if (JSON.stringify(now) !== JSON.stringify(item) || state.children.has(item.id)) return stale
  }
  if (insert) return undefined
  const ids = new Set<string>(frames.map(({ id }) => id))
  return state.margin.comments.some(({ at }) => ids.has(at.split('/')[0] ?? '')) ||
    [...state.edges.values()].some((edge) => framesOf(edge).some((id) => ids.has(id)))
    ? stale
    : undefined
}
/** Frames that go to other places, and connectors that take another way between them, in one step. */
export const tidying = record({
  moves: relocations,
  edges: patches.fields.changes,
  /** Swimlanes that make room for what is in them, and the frame around them. */
  rooms: Schema.optional(listOf(update)),
  /** The names of groups, which come or go. */
  names: Schema.optional(record({ insert: Schema.Boolean, frames: listOf(frame) })),
})
type Tidying = typeof tidying.Type
type Rooms = NonNullable<Tidying['rooms']>
type Names = NonNullable<Tidying['names']>

const turned = <Part extends { readonly before: unknown; readonly after: unknown }>(parts: readonly Part[]) =>
  parts.map((part) => ({ ...part, before: part.after, after: part.before }))

export const layoutChange = Object.freeze({
  version: 1,
  check: (state: BoardReader, { moves, edges, rooms = [], names }: Tidying) => {
    if (state.template !== undefined) return refuse('locked', 'Make an editable copy of this template first')
    if (moves.length + edges.length + rooms.length + (names?.frames.length ?? 0) === 0)
      return refuse('invalid', 'These frames are laid out like this already')
    return (
      checkRooms(state, rooms) ??
      (names && checkNames(state, names)) ??
      checkRelocations(state, moves) ??
      (edges.length === 0 ? undefined : edgesChange.check(state, { changes: edges }))
    )
  },
  touches: (state: BoardReader, { moves, edges, rooms = [], names }: Tidying): NonEmpty<Touch> => {
    const [first, ...others] = [
      ...relocationTouches(state, moves),
      ...(edges.length === 0 ? [] : edgesChange.touches(state, { changes: edges })),
      ...rooms.flatMap(({ id }): readonly Touch[] => [
        { writes: placeFrom(`${id}/size`), what: 'content' },
        { writes: placeFrom(`${id}/position`), what: 'content' },
        { uses: placeFrom(`${id}/locked`), what: 'content' },
      ]),
      ...(names?.frames ?? []).flatMap(({ id, parent }): readonly Touch[] => [
        { writes: placeFrom(id), what: 'existence' },
        ...(parent === null
          ? []
          : [
              { uses: placeFrom(parent), what: 'existence' as const },
              { uses: placeFrom(`${parent}/locked`), what: 'content' as const },
            ]),
      ]),
    ]
    if (first === undefined) throw new Error('Missing checked moves')
    return [first, ...others]
  },
  refuses: ['invalid', 'locked', 'deleted', 'changed_since'] as const,
  apply: (state: Board, { moves, edges, rooms, names }: Tidying) => {
    for (const item of names?.frames ?? []) {
      if (names?.insert === true) state.put(item)
      else state.remove(item.id)
    }
    for (const { id, after } of rooms ?? []) {
      const lane = state.frames.get(id)
      if (lane === undefined) throw new Error('Missing checked lane')
      state.put(patched(lane, after))
    }
    relocate(state, moves)
    if (edges.length > 0) edgesChange.apply(state, { changes: edges })
    return undoWith(restoreLayout, {
      moves: turned(moves),
      edges: turned(edges),
      ...(rooms && { rooms: turned(rooms) }),
      ...(names && { names: { ...names, insert: !names.insert } }),
    })
  },
})
export const restoreLayout: Inverse<BoardReader, Board, 'restoreLayout', Tidying> = defineInverse<BoardReader, Board>()(
  { ...layoutChange, name: 'restoreLayout', stored: tidying },
)
