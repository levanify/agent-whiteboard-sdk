import { Schema } from 'effect'
import { defineInverse, type Inverse, undoWith } from '../../kernel/define/edit.ts'
import { type NonEmpty, record } from '../../kernel/define/ids.ts'
import { placeFrom, type Touch } from '../../kernel/define/place.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { commentedOn } from '../../model/comment-spot.ts'
import { connector, edgeId, framesOf } from '../../model/connector.ts'
import { ancestry, type Board, type BoardReader, badEnds, type FrameId, heldBy } from '../../model/frame.ts'

const change = record({
  before: Schema.NullOr(connector),
  after: Schema.NullOr(connector),
  /** The connector that was drawn right over it. */
  under: Schema.optional(edgeId),
})
type Change = typeof change.Type

export function heldEnds(state: BoardReader, ids: Iterable<FrameId>) {
  for (const id of ids) {
    const chain = ancestry(state, id)
    if (isRefusal(chain)) return chain
    const held = heldBy(chain)
    if (held !== undefined) return held
  }
  return undefined
}
export function endsUsed(state: BoardReader, ids: Iterable<FrameId>): readonly Touch[] {
  const uses: Touch[] = []
  for (const id of ids) {
    const chain = ancestry(state, id)
    if (isRefusal(chain)) continue
    uses.push({ uses: placeFrom(id), what: 'existence' })
    for (const item of chain)
      uses.push(
        { uses: placeFrom(item.id + '/locked'), what: 'content' },
        { uses: placeFrom(item.id + '/parent'), what: 'content' },
      )
  }
  return uses
}
const endpoints = ({ before, after }: Change) =>
  new Set([before, after].flatMap((edge) => (edge === null ? [] : framesOf(edge))))
export const isDiscussed = ({ margin }: BoardReader, id: string): boolean =>
  margin.comments.some((comment) => commentedOn(comment) === id)
function check(state: BoardReader, { before, after }: Change) {
  if (state.template !== undefined) return refuse('locked', 'Make an editable copy of this template first')
  const edge = after ?? before
  if (edge === null || (before !== null && after !== null && before.id !== after.id))
    return refuse('invalid', 'Change one connector')
  if (JSON.stringify(state.edges.get(edge.id) ?? null) !== JSON.stringify(before))
    return refuse('changed_since', 'Inspect the current connector')
  if (after === null && isDiscussed(state, edge.id))
    return refuse('changed_since', 'Somebody has commented on this connector since. Delete the comments first')
  return badEnds(state, edge) ?? heldEnds(state, endpoints({ before, after }))
}
function touches(state: BoardReader, { before, after }: Change): NonEmpty<Touch> {
  const edge = after ?? before
  if (edge === null) throw new Error('Missing checked connector')
  return [
    { writes: placeFrom(edge.id), what: before === null || after === null ? 'existence' : 'content' },
    ...endsUsed(state, endpoints({ before, after })),
  ]
}
export const edgeChange = Object.freeze({
  version: 1,
  check,
  touches,
  refuses: ['invalid', 'deleted', 'locked', 'changed_since'] as const,
  apply: (state: Board, { before, after, under }: Change) => {
    const order = [...state.edges.keys()],
      above = after === null && before !== null ? order[order.indexOf(before.id) + 1] : undefined
    if (after !== null) state.connect(after, under)
    else if (before !== null) state.disconnect(before.id)
    return undoWith(restoreConnector, {
      before: after,
      after: before,
      ...(above === undefined ? {} : { under: above }),
    })
  },
})
export const restoreConnector: Inverse<BoardReader, Board, 'restoreConnector', Change> = defineInverse<
  BoardReader,
  Board
>()({
  ...edgeChange,
  name: 'restoreConnector',
  stored: change,
})
