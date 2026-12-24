import type { z } from 'zod'
import { defineInverse, type Inverse, undoWith } from '../../kernel/define/edit.ts'
import { type NonEmpty, record } from '../../kernel/define/ids.ts'
import { placeFrom, type Touch } from '../../kernel/define/place.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { type Connector, connector } from '../../model/connector.ts'
import { ancestry, type Board, type BoardReader } from '../../model/frame.ts'
import { compatible } from '../../model/semantic.ts'

const change = record({ before: connector.nullable(), after: connector.nullable() })
type Change = z.output<typeof change>

function endpoints({ before, after }: Change) {
  const ids = new Set<Connector['from']['id']>()
  for (const edge of [before, after])
    if (edge !== null) {
      ids.add(edge.from.id)
      ids.add(edge.to.id)
    }
  return ids
}
function check(state: BoardReader, { before, after }: Change) {
  if (state.template !== undefined) return refuse('locked', 'Make an editable copy of this template first')
  const edge = after ?? before
  if (edge === null || (before !== null && after !== null && before.id !== after.id))
    return refuse('invalid', 'Change one connector')
  if (JSON.stringify(state.edges.get(edge.id) ?? null) !== JSON.stringify(before))
    return refuse('changed_since', 'Inspect the current connector')
  if (!compatible(edge.semantic, state.frames.get(edge.from.id)?.entity, state.frames.get(edge.to.id)?.entity))
    return refuse('invalid', 'Choose compatible diagram endpoints')
  if (edge.from.id === edge.to.id) return refuse('invalid', 'Choose two different endpoints')
  for (const id of endpoints({ before, after })) {
    const chain = ancestry(state, id)
    if (isRefusal(chain)) return chain
    if (chain.some((frame) => frame.locked)) return refuse('locked', 'Unlock the endpoint before connecting')
  }
  return undefined
}
function touches(state: BoardReader, { before, after }: Change): NonEmpty<Touch> {
  const edge = after ?? before
  if (edge === null) throw new Error('Missing checked connector')
  const uses: Touch[] = []
  for (const id of endpoints({ before, after })) {
    const chain = ancestry(state, id)
    if (!isRefusal(chain)) {
      uses.push({ uses: placeFrom(id), what: 'existence' })
      for (const item of chain)
        uses.push(
          { uses: placeFrom(item.id + '/locked'), what: 'content' },
          { uses: placeFrom(item.id + '/parent'), what: 'content' },
        )
    }
  }
  return [{ writes: placeFrom(edge.id), what: before === null || after === null ? 'existence' : 'content' }, ...uses]
}
export const edgeChange = Object.freeze({
  version: 1,
  check,
  touches,
  refuses: ['invalid', 'deleted', 'locked', 'changed_since'] as const,
  apply: (state: Board, { before, after }: Change) => {
    if (after !== null) state.connect(after)
    else if (before !== null) state.disconnect(before.id)
    return undoWith(restoreConnector, { before: after, after: before })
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
