import { Result } from 'effect'
import { defineInverse, type Inverse, undoWith } from '../../kernel/define/edit.ts'
import { listOf, type NonEmpty, record } from '../../kernel/define/ids.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { placeFrom, type Touch } from '../../kernel/define/place.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { isRefusal, type Refusal, refuse } from '../../kernel/define/refusal.ts'
import {
  type Connector,
  edgeId,
  framesOf,
  type Patch,
  patch,
  patched,
  type Revision,
  revised,
} from '../../model/connector.ts'
import { type Board, type BoardReader, badEnds, frameInWorld } from '../../model/frame.ts'
import { endsUsed, heldEnds } from './restore-connector.ts'

/** Only the properties that change, so that two people can change different ones at the same time. */
export const patches = record({ changes: listOf(record({ id: edgeId, before: patch, after: patch })) })
type Patches = typeof patches.Type
const names = Object.keys(patch.fields) as readonly (keyof Patch)[]
const said = (change: Patch) => names.filter((name) => change[name] !== undefined)
/** What a connector has of the properties, and of the labels after its first one, that a change names. */
const pick = (edge: Connector, keys: readonly (keyof Patch)[], labels: readonly string[]) =>
  Object.fromEntries(
    keys.map((key) => [key, key === 'moreLabels' ? labels.map((id) => labelIn(edge, id)) : (edge[key] ?? null)]),
  )
function labelIn({ moreLabels = [] }: Connector, id: string) {
  const label = moreLabels.find((one) => one.id === id)
  return { id, is: label === undefined ? null : { text: label.text, at: label.at } }
}
const labelsNamed = ({ moreLabels = [] }: Patch): readonly string[] => moreLabels.map(({ id }) => id)

type Problem = Refusal<'invalid' | 'deleted'>
/** Each of these connectors as `next` makes it, with the properties that were asked for and all others that changed. */
export function changing(
  state: BoardReader,
  ids: readonly string[],
  asked: readonly string[],
  next: (edge: Connector) => Connector | Problem,
): Patches | Problem {
  const changes: (typeof patches.Encoded)['changes'][number][] = []
  for (const id of ids) {
    const key = readAs(edgeId, id)
    if (Result.isFailure(key)) return refuse('invalid', 'Supply connector IDs, e_...')
    const edge = state.edges.get(key.success)
    if (edge === undefined) return refuse('deleted', 'Choose an existing connector')
    const after = next(edge)
    if (isRefusal(after)) return after
    const labels = [...(edge.moreLabels ?? []), ...(after.moreLabels ?? [])]
      .map((label) => label.id)
      .filter((id, at, all) => all.indexOf(id) === at)
      .filter(
        (id) =>
          asked.includes(`moreLabels/${id}`) ||
          JSON.stringify(labelIn(edge, id)) !== JSON.stringify(labelIn(after, id)),
      )
    const keys = names.filter((name) =>
      name === 'moreLabels'
        ? labels.length > 0
        : asked.includes(name) || JSON.stringify(edge[name]) !== JSON.stringify(after[name]),
    )
    if (keys.length === 0) return refuse('invalid', 'Name at least one property to change')
    changes.push({ id: edge.id, before: pick(edge, keys, labels), after: pick(after, keys, labels) })
  }
  return mustBe(patches, { changes })
}
/** The same change to each of these connectors. */
export const revising = (state: BoardReader, ids: readonly string[], change: Revision) =>
  changing(
    state,
    ids,
    [
      ...Object.entries(change).flatMap(([name, said]) =>
        said === undefined ? [] : [name === 'bends' ? 'via' : name],
      ),
      ...(change.moreLabels ?? []).map((label) => `moreLabels/${label.id}`),
    ],
    (edge) => revised(edge, change, (frame) => frameInWorld(state, frame)),
  )

function after(state: BoardReader, { id, before, after }: Patches['changes'][number]) {
  const edge = state.edges.get(id)
  if (edge === undefined) return refuse('deleted', 'Choose an existing connector')
  const keys = said(before)
  const labels = labelsNamed(before)
  if (keys.length === 0 || keys.join() !== said(after).join() || labels.join() !== labelsNamed(after).join())
    return refuse('invalid', 'Name the same properties before and after')
  const now: Patch = mustBe(patch, pick(edge, keys, labels))
  if (keys.some((key) => JSON.stringify(now[key]) !== JSON.stringify(before[key])))
    return refuse('changed_since', 'Inspect the current connector')
  return { edge, next: patched(edge, after) }
}
function check(
  state: BoardReader,
  { changes }: Patches,
): Refusal<'invalid' | 'deleted' | 'locked' | 'changed_since'> | undefined {
  if (state.template !== undefined) return refuse('locked', 'Make an editable copy of this template first')
  if (changes.length === 0 || new Set(changes.map(({ id }) => id)).size !== changes.length)
    return refuse('invalid', 'Name each connector once')
  for (const change of changes) {
    const result = after(state, change)
    if (isRefusal(result)) return result
    const { edge, next } = result
    if (isRefusal(next)) return next
    const problem = badEnds(state, next) ?? heldEnds(state, new Set([...framesOf(edge), ...framesOf(next)]))
    if (problem !== undefined) return problem
  }
  return undefined
}
function touches(state: BoardReader, { changes }: Patches): NonEmpty<Touch> {
  const [first, ...others] = changes.flatMap(({ id, before, after }): readonly Touch[] => {
    const edge = state.edges.get(id),
      ends = [edge, after, before].flatMap((one) => [one?.from, one?.to]).filter((end) => end !== undefined)
    return [
      ...said(after)
        .flatMap((name) => (name === 'moreLabels' ? labelsNamed(after).map((label) => `${name}/${label}`) : [name]))
        .map((name) => ({ writes: placeFrom(`${id}/${name}`), what: 'content' as const })),
      ...endsUsed(state, new Set(ends.flatMap((end) => ('id' in end ? [end.id] : [])))),
    ]
  })
  if (first === undefined) throw new Error('Missing checked connectors')
  return [first, ...others]
}
export const edgesChange = Object.freeze({
  version: 1,
  check,
  touches,
  refuses: ['invalid', 'deleted', 'locked', 'changed_since'] as const,
  apply: (state: Board, { changes }: Patches) => {
    for (const { id, after } of changes) {
      const edge = state.edges.get(id)
      if (edge === undefined) throw new Error('Missing checked connector')
      const next = patched(edge, after)
      if (isRefusal(next)) throw new Error(next.message)
      state.connect(next)
    }
    return undoWith(restoreConnectors, {
      changes: changes.map(({ id, before, after }) => ({ id, before: after, after: before })),
    })
  },
})
export const restoreConnectors: Inverse<BoardReader, Board, 'restoreConnectors', Patches> = defineInverse<
  BoardReader,
  Board
>()({
  ...edgesChange,
  name: 'restoreConnectors',
  stored: patches,
})
