import type { z } from 'zod'
import { listOf, record } from '../kernel/define/ids.ts'
import { placeFrom, type Touch } from '../kernel/define/place.ts'
import { isRefusal, refuse } from '../kernel/define/refusal.ts'
import { ancestry, type Board, type BoardReader, distance, type FrameId, heldBy, origin, subtreeSize } from './frame.ts'
import { objectId } from './spatial-index.ts'

const point = record({ x: distance, y: distance })
/** Many frames that go to other places in one step. */
export const relocations = listOf(record({ id: objectId, before: point, after: point }))
export type Relocations = z.output<typeof relocations>

export function checkRelocations(state: BoardReader, moves: Relocations) {
  if (new Set(moves.map((move) => move.id)).size !== moves.length) return refuse('invalid', 'Move each frame once')
  for (const { id, before, after } of moves) {
    const item = state.frames.get(id)
    if (item === undefined) return refuse('deleted', 'Choose existing frames')
    const chain = ancestry(state, item.parent)
    if (isRefusal(chain)) return chain
    const held = heldBy([...chain, item])
    if (held !== undefined) return held
    if (item.x !== before.x || item.y !== before.y)
      return refuse('changed_since', 'These frames have moved. Read them again first')
    const at = origin(chain)
    if (subtreeSize(state, item, at.x + after.x, at.y + after.y) === undefined)
      return refuse('invalid', 'Lay these frames out closer to the middle of the board')
  }
  return undefined
}

export function relocationTouches(state: BoardReader, moves: Relocations): readonly Touch[] {
  const touches: Touch[] = [],
    known = new Set<FrameId>()
  for (const { id } of moves) {
    touches.push(
      { writes: placeFrom(`${id}/position`), what: 'content' },
      { uses: placeFrom(`${id}/size`), what: 'content' },
    )
    for (
      let up: FrameId | null | undefined = id;
      up !== undefined && up !== null && !known.has(up);
      up = state.frames.get(up)?.parent
    ) {
      known.add(up)
      touches.push(
        { uses: placeFrom(`${up}/locked`), what: 'content' },
        { uses: placeFrom(`${up}/parent`), what: 'content' },
      )
    }
  }
  return touches
}

export function relocate(state: Board, moves: Relocations): void {
  for (const { id, after } of moves) {
    const item = state.frames.get(id)
    if (item === undefined) throw new Error('Missing checked frame')
    state.put(Object.freeze({ ...item, ...after }))
  }
}
