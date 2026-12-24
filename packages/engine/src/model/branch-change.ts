import { z } from 'zod'
import type { Context } from '../kernel/define/edit.ts'
import { record } from '../kernel/define/ids.ts'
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

const slot = Object.freeze({ id: z.string(), parent: z.string().nullable(), position: z.int().nonnegative() })
const label = z.string().max(2048).regex(/\S/)
export const addition = record({
  ...slot,
  label,
  branch: z
    .string()
    .optional()
    .describe('An ID of your own, like n_plan, so that edits after it in the same batch can use it'),
})
export const naming = record({ id: z.string(), branch: z.string(), label })
export const removal = record({ id: z.string(), branch: z.string() })
export const movement = record({ ...slot, branch: z.string() })
export const look = record({
  id: z.string(),
  branch: z.string().optional().describe('Leave it out for all branches of the map'),
  collapsed: z
    .boolean()
    .optional()
    .describe('true folds it: what hangs on it is not drawn, only how many they are. false unfolds it'),
  colour: z
    .string()
    .nullable()
    .optional()
    .describe('Such as #e0457b, also for what hangs on it and has none of its own. null is the colour of the map'),
  bold: z.boolean().optional(),
})
export const mapLook = record({
  id: z.string(),
  layout: z
    .enum(mapLayouts)
    .optional()
    .describe('Where the branches grow. both puts the first half of them on the right and the others on the left'),
  line: z.enum(mapLines).optional(),
})
export const replaceMapStyle = record({
  kind: z.literal('mapStyle'),
  id: objectId,
  before: mapStyle.nullable(),
  after: mapStyle.nullable(),
})
export const replaceBranches = record({
  kind: z.literal('branches'),
  id: objectId,
  before: branches.nullable(),
  after: branches.nullable(),
})

export function insertBranch(
  state: BoardReader,
  input: z.output<typeof addition> | z.output<typeof movement>,
  context: Context,
) {
  const root = objectId.safeParse(input.id),
    parent = branchId.nullable().safeParse(input.parent)
  if (!root.success || !parent.success) return refuse('invalid', 'Use a frame and branch ID')
  const item = state.frames.get(root.data)
  if (item === undefined) return refuse('deleted', 'Choose an existing frame')
  if (item.branches === undefined && (!('label' in input) || parent.data !== null))
    return refuse('invalid', `${called(item)} has no mind map. addBranch starts one`)
  const before = item.branches ?? []
  const moving = 'label' in input ? undefined : before.find((branch) => branch.id === input.branch)
  if (
    (!('label' in input) && moving === undefined) ||
    (parent.data !== null && !before.some((branch) => branch.id === parent.data))
  ) {
    return refuse('deleted', 'This map has no such branch. Read it again for the IDs')
  }
  const remaining = before.filter((branch) => branch !== moving)
  const siblings = remaining.filter((branch) => branch.parent === parent.data)
  if (input.position > siblings.length || remaining.length >= 1000)
    return refuse('invalid', 'Choose a sibling position within a map of at most 1000 branches')
  const node =
    'label' in input
      ? { id: input.branch ?? 'n_' + context.ids.next().replace(/[^a-zA-Z0-9]/g, ''), label: input.label }
      : moving
  const list = withBranch<Pick<Branch, 'parent'>>(remaining, { ...node, parent: parent.data }, input.position),
    after = settled(list as Branch[])
  const result = replaceBranches.safeParse({ kind: 'branches', id: item.id, before: item.branches ?? null, after })
  return result.success ? result.data : refuse('invalid', 'Use unique branch IDs, valid labels and an acyclic map')
}

/** What becomes of the branches when one of them is changed. */
const changing =
  <Input extends { readonly id: string; readonly branch: string }>(
    change: (list: readonly Branch[], input: Input) => readonly Branch[],
  ) =>
  (state: BoardReader, input: Input) => {
    const root = objectId.safeParse(input.id),
      item = root.success ? state.frames.get(root.data) : undefined
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    if (item.branches?.some(({ id }) => id === input.branch) !== true)
      return refuse('deleted', 'This map has no such branch. Read it again for the IDs')
    const after = settled(change(item.branches, input)),
      result = replaceBranches.safeParse({
        kind: 'branches',
        id: item.id,
        before: item.branches,
        after: after.length === 0 ? null : after,
      })
    return result.success ? result.data : refuse('invalid', 'Use a valid label')
  }
export const renamed = changing<z.output<typeof naming>>((list, { branch, label }) =>
  list.map((one) => (one.id === branch ? { ...one, label: label as Branch['label'] } : one)),
)
export const pruned = changing<z.output<typeof removal>>((list, { branch }) => withoutBranch(list, branch))

const aMap = (state: BoardReader, id: string) => {
  const root = objectId.safeParse(id),
    item = root.success ? state.frames.get(root.data) : undefined
  if (item === undefined) return refuse('deleted', 'Choose an existing frame')
  if (item.branches === undefined) return refuse('invalid', `${called(item)} has no mind map. addBranch starts one`)
  return { ...item, branches: item.branches }
}
/** Folds, colours or makes bold one branch, or all of them. */
export function restyled(state: BoardReader, { id, branch, collapsed, colour, bold }: z.output<typeof look>) {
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
  const result = replaceBranches.safeParse({ kind: 'branches', id: item.id, before: item.branches, after })
  return result.success ? result.data : refuse('invalid', 'Colours are written like #e0457b')
}
export function laidOut(state: BoardReader, { id, layout, line }: z.output<typeof mapLook>) {
  const item = aMap(state, id)
  if (isRefusal(item)) return item
  if (layout === undefined && line === undefined) return refuse('invalid', 'Give a layout or a line')
  const way = layout ?? item.mapStyle?.layout ?? 'right',
    form = line ?? item.mapStyle?.line ?? 'elbow'
  const after = { ...(way === 'right' ? {} : { layout: way }), ...(form === 'elbow' ? {} : { line: form }) }
  return replaceMapStyle.parse({
    ...{ kind: 'mapStyle', id: item.id, before: item.mapStyle ?? null },
    after: Object.keys(after).length === 0 ? null : after,
  })
}
