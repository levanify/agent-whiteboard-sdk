import { compatible } from '../../model/semantic.ts'
import { defineInverse, undoWith, type Inverse } from '../../kernel/define/edit.ts'
import { placeFrom, type Touch } from '../../kernel/define/place.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { type NonEmpty } from '../../kernel/define/ids.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { graphChange, type GraphChange } from '../../model/flow.ts'

const stale = () => refuse('changed_since', 'Inspect the current flow before replacing it')
const invalid = () => refuse('invalid', 'Use unique unlocked flow nodes and links within the imported graph')
function check(state: BoardReader, { frames, edges, insert }: GraphChange) {
  if (state.template !== undefined) return refuse('unsupported', 'Make an editable copy of this template first')
  if (frames.length === 0 || frames.length > 1000 || edges.length > 1000) return invalid()
  const nodes = new Map(frames.map((item) => [item.id, item.entity])),
    links = new Set(edges.map((edge) => edge.id))
  if (nodes.size !== frames.length || links.size !== edges.length) return invalid()
  for (const item of frames) {
    if (item.parent !== null || item.locked || item.x + item.width <= item.x || item.y + item.height <= item.y)
      return invalid()
    const current = state.frames.get(item.id)
    if (
      insert ? current !== undefined : JSON.stringify(current) !== JSON.stringify(item) || state.children.has(item.id)
    )
      return stale()
  }
  for (const edge of edges) {
    if (edge.from.id === edge.to.id || !nodes.has(edge.from.id) || !nodes.has(edge.to.id)) return invalid()
    if (!compatible(edge.semantic, nodes.get(edge.from.id), nodes.get(edge.to.id))) return invalid()
    const current = state.edges.get(edge.id)
    if (insert ? current !== undefined : JSON.stringify(current) !== JSON.stringify(edge)) return stale()
  }
  if (!insert) {
    const anchors = new Set(state.margin.comments.map((c) => c.at.split('/')[0]))
    if (frames.some((item) => anchors.has(item.id))) return stale()
    for (const edge of state.edges.values()) {
      if (!links.has(edge.id) && (nodes.has(edge.from.id) || nodes.has(edge.to.id))) return stale()
    }
  }
  return undefined
}

function touches(_state: BoardReader, change: GraphChange): NonEmpty<Touch> {
  const [first, ...others] = change.frames
  if (first === undefined) throw new Error('Missing checked flow')
  const touch = (item: { readonly id: string }): Touch => ({ writes: placeFrom(item.id), what: 'existence' })
  return [touch(first), ...others.map(touch), ...change.edges.map(touch)]
}

export const flowChange = Object.freeze({
  version: 1,
  check,
  touches,
  refuses: ['invalid', 'unsupported', 'changed_since'] as const,
  apply: (state: Board, change: GraphChange) => {
    if (change.insert) {
      for (const item of change.frames) state.put(item)
      for (const edge of change.edges) state.connect(edge)
    } else {
      for (const edge of change.edges) state.disconnect(edge.id)
      for (const item of change.frames) state.remove(item.id)
    }
    return undoWith(restoreFlow, { ...change, insert: !change.insert })
  },
})
export const restoreFlow: Inverse<BoardReader, Board, 'restoreFlow', GraphChange> = defineInverse<BoardReader, Board>()(
  {
    ...flowChange,
    name: 'restoreFlow',
    stored: graphChange,
  },
)
