import { Schema } from 'effect'
import { lastingId, lastingText, record } from '../kernel/define/ids.ts'
import { colour } from './style.ts'

export const branchId = lastingId('Branch', 'n_')
const title = lastingText('BranchLabel', 2048, /\S/).check(Schema.makeFilter((text) => text.isWellFormed()))
const branch = record({
  id: branchId,
  parent: Schema.NullOr(branchId),
  label: title,
  /** What hangs on it is not drawn. */
  collapsed: Schema.optional(Schema.Literal(true)),
  /** Also for what hangs on it and has none of its own. */
  colour: Schema.optional(colour),
  bold: Schema.optional(Schema.Literal(true)),
})
export type Branch = typeof branch.Type

export const mapLayouts = ['right', 'left', 'both', 'down'] as const
export const mapLines = ['elbow', 'curved', 'straight'] as const
/** Which way a mind map grows, and its lines. To the right and with elbows is the usual one, which is not kept. */
export const mapStyle = record({
  layout: Schema.optional(Schema.Literals(['left', 'both', 'down'])),
  line: Schema.optional(Schema.Literals(['curved', 'straight'])),
})
export type MapStyle = typeof mapStyle.Type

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

/** Each branch that is not drawn, with the folded one in sight that it is in. */
export function foldedInto(items: readonly Branch[]): ReadonlyMap<string, string> {
  const into = new Map<string, string>()
  if (items.every(({ collapsed }) => collapsed === undefined)) return into
  const folded = new Set<string>(items.flatMap(({ id, collapsed }) => (collapsed ? [id] : [])))
  for (const { item } of branchTree(items)) {
    if (item.parent === null) continue
    const at = into.get(item.parent) ?? (folded.has(item.parent) ? item.parent : undefined)
    if (at !== undefined) into.set(item.id, at)
  }
  return into
}
/** The same frames with some folded branches open, each named by its frame and itself: `b_1/n_2`. */
export function opened<F extends { readonly id: string; readonly branches?: readonly Branch[] | undefined }>(
  frames: F[],
  open: ReadonlySet<string> | undefined,
): F[] {
  if (open === undefined || open.size === 0) return frames
  return frames.map((frame) => {
    if (frame.branches?.some(({ id, collapsed }) => collapsed && open.has(`${frame.id}/${id}`)) !== true) return frame
    const branches = frame.branches.map((one) => {
      const { collapsed: _, ...rest } = one
      return open.has(`${frame.id}/${one.id}`) ? rest : one
    })
    return { ...frame, branches }
  })
}
/** Without folds that hide nothing: the next branch that is put there would not be seen. */
export function settled<T extends Pick<Branch, 'id' | 'parent' | 'collapsed'>>(items: readonly T[]): readonly T[] {
  const parents = new Set<string | null>(items.map(({ parent }) => parent))
  return items.map((item) => {
    if (item.collapsed === undefined || parents.has(item.id)) return item
    const { collapsed: _, ...rest } = item
    return rest as T
  })
}

/** The list with this branch at a place among its siblings. */
export function withBranch<T extends Pick<Branch, 'parent'>>(list: readonly T[], node: T, position: number): T[] {
  const next = list.filter(({ parent }) => parent === node.parent)[position],
    index = next === undefined ? list.length : list.indexOf(next)
  return [...list.slice(0, index), node, ...list.slice(index)]
}
/** The list without a branch and all that hangs on it. */
export function withoutBranch(list: readonly Branch[], id: string): readonly Branch[] {
  const gone = new Set<string | null>([id])
  for (const { item } of branchTree(list)) if (gone.has(item.parent)) gone.add(item.id)
  return list.filter((branch) => !gone.has(branch.id))
}

export const branches = Schema.Array(branch)
  .check(Schema.isMinLength(1), Schema.isMaxLength(1000))
  .annotate({ readOnly: true })
  .check(
    Schema.makeFilter(
      (items) =>
        new Set(items.map((item) => item.id)).size === items.length && branchTree(items).length === items.length,
    ),
  )
