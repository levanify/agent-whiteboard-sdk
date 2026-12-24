import { z } from 'zod'
import { lastingId, lastingText, record } from '../kernel/define/ids.ts'

export const branchId = lastingId('Branch', 'n_')
const title = lastingText('BranchLabel', 2048, /\S/).refine((text) => text.isWellFormed())
const branch = record({ id: branchId, parent: branchId.nullable(), label: title })
export type Branch = z.output<typeof branch>

export function branchTree(items: readonly Branch[]) {
  const groups = new Map<Branch['parent'], Branch[]>()
  for (const item of items) {
    const group = groups.get(item.parent) ?? []
    group.push(item)
    groups.set(item.parent, group)
  }
  const pending = (groups.get(null) ?? []).reverse().map((item) => ({ item, depth: 1 }))
  const order = []
  while (pending.length > 0) {
    const entry = pending.pop()
    if (entry === undefined) break
    order.push(entry)
    for (const item of (groups.get(entry.item.id) ?? []).reverse()) pending.push({ item, depth: entry.depth + 1 })
  }
  return order
}

export const branches = z
  .array(branch)
  .min(1)
  .max(1000)
  .readonly()
  .refine(
    (items) => new Set(items.map((item) => item.id)).size === items.length && branchTree(items).length === items.length,
  )
