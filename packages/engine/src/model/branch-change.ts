import { Result, Schema } from 'effect'
import type { Context } from '../kernel/define/edit.ts'
import { isUpTo } from '../kernel/define/formats.ts'
import { record } from '../kernel/define/ids.ts'
import { mustBe } from '../kernel/define/must-be.ts'
import { readAs } from '../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../kernel/define/refusal.ts'
import {
  type Branch,
  branches,
  branchId,
  mapLayouts,
  mapLines,
  mapStyle,
  settled,
  withBranch,
  withoutBranch,
} from './branches.ts'
import { type BoardReader, called } from './frame.ts'
import { objectId } from './spatial-index.ts'

const slot = Object.freeze({ id: Schema.String, parent: Schema.NullOr(Schema.String), position: Schema.Natural })
const label = Schema.String.check(isUpTo(2048), Schema.isPattern(/\S/))
export const addition = record({
  ...slot,
  label,
  branch: Schema.optional(
    Schema.String.annotate({
      description: 'An ID of your own, like n_plan, so that edits after it in the same batch can use it',
    }),
  ),
})
export const naming = record({ id: Schema.String, branch: Schema.String, label })
export const removal = record({ id: Schema.String, branch: Schema.String })
export const movement = record({ ...slot, branch: Schema.String })
export const look = record({
  id: Schema.String,
  branch: Schema.optional(Schema.String.annotate({ description: 'Leave it out for all branches of the map' })),
  collapsed: Schema.optional(
    Schema.Boolean.annotate({
      description: 'true folds it: what hangs on it is not drawn, only how many they are. false unfolds it',
    }),
  ),
  colour: Schema.optional(
    Schema.NullOr(Schema.String).annotate({
      description: 'Such as #e0457b, also for what hangs on it and has none of its own. null is the colour of the map',
    }),
  ),
  bold: Schema.optional(Schema.Boolean),
})
export const mapLook = record({
  id: Schema.String,
  layout: Schema.optional(
    Schema.Literals(mapLayouts).annotate({
      description: 'Where the branches grow. both puts the first half of them on the right and the others on the left',
    }),
  ),
  line: Schema.optional(Schema.Literals(mapLines)),
})
export const replaceMapStyle = record({
  kind: Schema.Literal('mapStyle'),
  id: objectId,
  before: Schema.NullOr(mapStyle),
  after: Schema.NullOr(mapStyle),
})
export const replaceBranches = record({
  kind: Schema.Literal('branches'),
  id: objectId,
  before: Schema.NullOr(branches),
  after: Schema.NullOr(branches),
})

const branchIfAny = Schema.NullOr(branchId)
export function insertBranch(state: BoardReader, input: typeof addition.Type | typeof movement.Type, context: Context) {
  const root = readAs(objectId, input.id),
    parent = readAs(branchIfAny, input.parent)
  if (Result.isFailure(root) || Result.isFailure(parent)) return refuse('invalid', 'Use a frame and branch ID')
  const item = state.frames.get(root.success)
  if (item === undefined) return refuse('deleted', 'Choose an existing frame')
  if (item.branches === undefined && (!('label' in input) || parent.success !== null))
    return refuse('invalid', `${called(item)} has no mind map. addBranch starts one`)
  const before = item.branches ?? []
  const moving = 'label' in input ? undefined : before.find((branch) => branch.id === input.branch)
  if (
    (!('label' in input) && moving === undefined) ||
    (parent.success !== null && !before.some((branch) => branch.id === parent.success))
  ) {
    return refuse('deleted', 'This map has no such branch. Read it again for the IDs')
  }
  const remaining = before.filter((branch) => branch !== moving)
  const siblings = remaining.filter((branch) => branch.parent === parent.success)
  if (input.position > siblings.length || remaining.length >= 1000)
    return refuse('invalid', 'Choose a sibling position within a map of at most 1000 branches')
  const node =
    'label' in input
      ? { id: input.branch ?? 'n_' + context.ids.next().replace(/[^a-zA-Z0-9]/g, ''), label: input.label }
      : moving
  const list = withBranch<Pick<Branch, 'parent'>>(remaining, { ...node, parent: parent.success }, input.position),
    after = settled(list as Branch[])
  const result = readAs(replaceBranches, { kind: 'branches', id: item.id, before: item.branches ?? null, after })
  return Result.isSuccess(result)
    ? result.success
    : refuse('invalid', 'Use unique branch IDs, valid labels and an acyclic map')
}

/** What becomes of the branches when one of them is changed. */
const changing =
  <Input extends { readonly id: string; readonly branch: string }>(
    change: (list: readonly Branch[], input: Input) => readonly Branch[],
  ) =>
  (state: BoardReader, input: Input) => {
    const root = readAs(objectId, input.id),
      item = Result.isSuccess(root) ? state.frames.get(root.success) : undefined
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    if (item.branches?.some(({ id }) => id === input.branch) !== true)
      return refuse('deleted', 'This map has no such branch. Read it again for the IDs')
    const after = settled(change(item.branches, input)),
      result = readAs(replaceBranches, {
        kind: 'branches',
        id: item.id,
        before: item.branches,
        after: after.length === 0 ? null : after,
      })
    return Result.isSuccess(result) ? result.success : refuse('invalid', 'Use a valid label')
  }
export const renamed = changing<typeof naming.Type>((list, { branch, label }) =>
  list.map((one) => (one.id === branch ? { ...one, label: label as Branch['label'] } : one)),
)
export const pruned = changing<typeof removal.Type>((list, { branch }) => withoutBranch(list, branch))

const aMap = (state: BoardReader, id: string) => {
  const root = readAs(objectId, id),
    item = Result.isSuccess(root) ? state.frames.get(root.success) : undefined
  if (item === undefined) return refuse('deleted', 'Choose an existing frame')
  if (item.branches === undefined) return refuse('invalid', `${called(item)} has no mind map. addBranch starts one`)
  return { ...item, branches: item.branches }
}
/** Folds, colours or makes bold one branch, or all of them. */
export function restyled(state: BoardReader, { id, branch, collapsed, colour, bold }: typeof look.Type) {
  const item = aMap(state, id)
  if (isRefusal(item)) return item
  if (collapsed === undefined && colour === undefined && bold === undefined)
    return refuse('invalid', 'Give collapsed, colour or bold')
  if (branch !== undefined && !item.branches.some((one) => one.id === branch))
    return refuse('deleted', 'This map has no such branch. Read it again for the IDs')
  const parents = new Set<string | null>(item.branches.map(({ parent }) => parent))
  if (collapsed === true && !item.branches.some((one) => parents.has(one.id) && (branch ?? one.id) === one.id))
    return refuse('invalid', 'Nothing hangs on it, so there is nothing to fold')
  const after = item.branches.map((one) => {
    if (branch !== undefined && one.id !== branch) return one
    const next = {
      ...one,
      ...(collapsed === undefined ? {} : { collapsed }),
      ...(colour === undefined ? {} : { colour }),
      ...(bold === undefined ? {} : { bold }),
    }
    const isFolded = next.collapsed === true && parents.has(one.id)
    return {
      ...{ id: one.id, parent: one.parent, label: one.label },
      ...(isFolded ? { collapsed: true } : {}),
      ...(next.colour === undefined || next.colour === null ? {} : { colour: next.colour }),
      ...(next.bold === true ? { bold: true } : {}),
    }
  })
  const result = readAs(replaceBranches, { kind: 'branches', id: item.id, before: item.branches, after })
  return Result.isSuccess(result) ? result.success : refuse('invalid', 'Colours are written like #e0457b')
}
export function laidOut(state: BoardReader, { id, layout, line }: typeof mapLook.Type) {
  const item = aMap(state, id)
  if (isRefusal(item)) return item
  if (layout === undefined && line === undefined) return refuse('invalid', 'Give a layout or a line')
  const way = layout ?? item.mapStyle?.layout ?? 'right',
    form = line ?? item.mapStyle?.line ?? 'elbow'
  const after = { ...(way === 'right' ? {} : { layout: way }), ...(form === 'elbow' ? {} : { line: form }) }
  return mustBe(replaceMapStyle, {
    ...{ kind: 'mapStyle', id: item.id, before: item.mapStyle ?? null },
    after: Object.keys(after).length === 0 ? null : after,
  })
}
