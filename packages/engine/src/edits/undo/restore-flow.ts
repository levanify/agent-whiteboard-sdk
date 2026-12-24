import { defineInverse, type Inverse, undoWith } from '../../kernel/define/edit.ts'
import type { NonEmpty } from '../../kernel/define/ids.ts'
import { placeFrom, type Touch } from '../../kernel/define/place.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { framesOf } from '../../model/connector.ts'
import { type GraphChange, graphChange } from '../../model/flow.ts'
import { Board, type BoardReader, validTree } from '../../model/frame.ts'

export const mostFrames = 1_000
export const mostConnectors = 2_000
const stale = () => refuse('changed_since', 'Somebody has changed this or built on it since')
const invalid = () =>
  refuse('invalid', 'Use unique IDs, parents and arrow ends that are among these frames, and compatible links')
const taken = (id: string) => refuse('invalid', `The ID ${id} is taken. Use a new one`)
function check(state: BoardReader, { frames, edges, insert }: GraphChange) {
  if (state.template !== undefined) return refuse('unsupported', 'Make an editable copy of this template first')
  if (frames.length + edges.length === 0 || frames.length > mostFrames || edges.length > mostConnectors)
    return refuse(
      'invalid',
      `Insert something, and at most ${mostFrames} frames and ${mostConnectors} connectors at a time`,
    )
  const nodes = new Set<string>(frames.map((item) => item.id)),
    links = new Set<string>(edges.map((edge) => edge.id))
  if (insert && frames.some((item) => item.locked)) return refuse('invalid', 'Insert unlocked frames')
  if (nodes.size !== frames.length || links.size !== edges.length) return invalid()
  if (frames.some((item) => item.parent !== null && !nodes.has(item.parent))) return invalid()
  const group = new Board('', frames)
  for (const edge of edges) group.connect(edge)
  if (!validTree(group)) return invalid()
  for (const [items, there] of [
    [frames, state.frames],
    [edges, state.edges],
  ] as const) {
    const current = new Map<string, unknown>(there)
    for (const item of items) {
      if (insert && current.has(item.id)) return taken(item.id)
      if (!insert && JSON.stringify(current.get(item.id)) !== JSON.stringify(item)) return stale()
    }
  }
  if (!insert) {
    const anchors = new Set(state.margin.comments.map((c) => c.at.split('/')[0]))
    if ([...frames, ...edges].some((item) => anchors.has(item.id))) return stale()
    if (frames.some((item) => [...(state.children.get(item.id) ?? [])].some((id) => !nodes.has(id)))) return stale()
    for (const edge of state.edges.values()) {
      if (!links.has(edge.id) && framesOf(edge).some((id) => nodes.has(id))) return stale()
    }
  }
  return undefined
}

function touches(_state: BoardReader, change: GraphChange): NonEmpty<Touch> {
  const [first, ...others] = [...change.frames, ...change.edges].map(
    ({ id }): Touch => ({ writes: placeFrom(id), what: 'existence' }),
  )
  if (first === undefined) throw new Error('Missing checked flow')
  return [first, ...others]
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
