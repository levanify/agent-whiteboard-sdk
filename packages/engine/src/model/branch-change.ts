import { z } from 'zod'
import type { Context } from '../kernel/define/edit.ts'
import { record } from '../kernel/define/ids.ts'
import { refuse } from '../kernel/define/refusal.ts'
import { branches, branchId } from './branches.ts'
import type { BoardReader } from './frame.ts'
import { objectId } from './spatial-index.ts'

const slot = Object.freeze({ id: z.string(), parent: z.string().nullable(), position: z.int().nonnegative() })
export const addition = record({ ...slot, label: z.string().max(2048).regex(/\S/) })
export const movement = record({ ...slot, branch: z.string() })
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
  if (item === undefined) return refuse('deleted', 'Choose an existing root')
  const before = item.branches ?? []
  const moving = 'branch' in input ? before.find((branch) => branch.id === input.branch) : undefined
  if (
    ('branch' in input && moving === undefined) ||
    (parent.data !== null && !before.some((branch) => branch.id === parent.data))
  ) {
    return refuse('deleted', 'Choose an existing branch in this map')
  }
  const remaining = before.filter((branch) => branch !== moving)
  const siblings = remaining.filter((branch) => branch.parent === parent.data)
  if (input.position > siblings.length || remaining.length >= 1000)
    return refuse('invalid', 'Choose a sibling position within a map of at most 1000 branches')
  const next = siblings[input.position]
  const index = next === undefined ? remaining.length : remaining.indexOf(next)
  const node =
    'label' in input ? { id: 'n_' + context.ids.next().replace(/[^a-zA-Z0-9]/g, ''), label: input.label } : moving
  const after = [...remaining.slice(0, index), { ...node, parent: input.parent }, ...remaining.slice(index)]
  const result = replaceBranches.safeParse({ kind: 'branches', id: item.id, before: item.branches ?? null, after })
  return result.success ? result.data : refuse('invalid', 'Use unique branch IDs, valid labels and an acyclic map')
}
