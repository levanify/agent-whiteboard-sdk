import { type mapNodes, withBranch } from '@agent-whiteboard/engine'
import type { Box, Point } from './chosen.ts'
import type { Command, WorldFrame } from './frame-properties.tsx'

export type Branches = NonNullable<WorldFrame['branches']>
export type Branch = Branches[number]
export type Node = ReturnType<typeof mapNodes>[number]
/** Half the width and height of a branch as it is drawn. */
export const half = { x: 84, y: 26 }
export const boxOf = ({ x, y }: Point): Box => ({ x: x - half.x, y: y - half.y, width: 2 * half.x, height: 2 * half.y })

export const newBranchId = (): Branch['id'] => `n_${crypto.randomUUID().replaceAll('-', '')}` as Branch['id']

/** Where a new branch would go. It is on the map only once it has a label. */
export interface Draft {
  readonly frame: string
  readonly branch: Branch['id']
  readonly parent: Branch['parent']
  readonly position: number
}
export const drafted = (branches: Branches | undefined, { branch, parent, position }: Draft): Branches =>
  withBranch(unfolded(branches ?? [], parent), { id: branch, parent, label: '' as Branch['label'] }, position)
/** The branches with this one unfolded, so that what is put on it can be seen. */
const unfolded = (branches: Branches, id: Branch['parent']): Branches =>
  branches.map((one) => {
    const { collapsed, ...rest } = one
    return collapsed && one.id === id ? rest : one
  })
/** The folded branches that this one is in. */
export function foldsAbove(branches: Branches, id: string): readonly string[] {
  const byId = new Map<string, Branch>(branches.map((one) => [one.id, one])),
    above: string[] = []
  for (let at = byId.get(id)?.parent; at; at = byId.get(at)?.parent)
    if (byId.get(at)?.collapsed === true) above.push(at)
  return above
}

const siblings = (nodes: readonly Node[], { id, parent }: Pick<Node, 'id' | 'parent'>) =>
  nodes.filter((node) => node.parent === parent && node.id !== id)
/** Also of a folded branch, if it is asked of all branches and not only of those that are drawn. */
export const childrenOf = <N extends Pick<Branch, 'parent'>>(
  nodes: readonly N[] | undefined,
  parent: Branch['parent'],
): readonly N[] => (nodes ?? []).filter((node) => node.parent === parent)
/** Where a branch stands among its siblings. */
export const placeOf = (nodes: readonly Pick<Node, 'id' | 'parent'>[], node: Pick<Node, 'id' | 'parent'>): number =>
  childrenOf(nodes, node.parent).findIndex(({ id }) => id === node.id)

const backTo = { right: 'ArrowLeft', left: 'ArrowRight', down: 'ArrowUp' } as const,
  onTo = { right: 'ArrowRight', left: 'ArrowLeft', down: 'ArrowDown' } as const
/** The key that moves a branch before or after its neighbour. */
export const steps = ({ way }: Pick<Node, 'way'>, key: string): -1 | 0 | 1 => {
  const [before, after] = way === 'down' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
  return key === before ? -1 : key === after ? 1 : 0
}
/** What this one hangs on. For the first branches that is the frame of the map, which is `null`. */
export const above = (nodes: readonly Node[], from: Node): Node | null | undefined =>
  from.parent === null ? null : nodes.find((node) => node.id === from.parent)
/** The branch that an arrow key leads to, or `null` for the frame. */
export function towards(nodes: readonly Node[], from: Node, key: string): Node | null | undefined {
  if (key === backTo[from.way]) return above(nodes, from)
  if (key === onTo[from.way]) return childrenOf(nodes, from.id)[0]
  const by = steps(from, key),
    [along, across] = from.way === 'down' ? (['x', 'y'] as const) : (['y', 'x'] as const)
  return nodes
    .filter((node) => node[across] === from[across] && (node[along] - from[along]) * by > 0)
    .sort((a, b) => (a[along] - b[along]) * by)[0]
}
/** What has the focus once a branch is gone. */
export function afterDeleting(nodes: readonly Node[], gone: Node): Node | null {
  const at = placeOf(nodes, gone),
    others = siblings(nodes, gone)
  return others[at] ?? others.at(-1) ?? nodes.find((node) => node.id === gone.parent) ?? null
}

export interface Landing {
  readonly parent: Branch['parent']
  readonly position: number
  /** What to mark: the branch or the frame it goes under, or the line between two branches. */
  readonly mark: Box
  readonly isLine: boolean
}
/** Where a branch goes that is let go here: under a branch or the frame, or beside a branch. Never under itself. */
export function landing(frame: WorldFrame, nodes: readonly Node[], pulled: Node, at: Point): Landing | undefined {
  const own = new Set<Branch['parent']>([pulled.id])
  // Every branch comes after the one it hangs on.
  for (const node of nodes) if (own.has(node.parent)) own.add(node.id)
  const free = nodes.filter((node) => !own.has(node.id)),
    away = (node: Node) => ({ x: Math.abs(at.x - node.x), y: Math.abs(at.y - node.y) })
  const last = (parent: Branch['parent']) =>
    childrenOf(frame.branches, parent).filter(({ id }) => id !== pulled.id).length
  const over = free.find((node) => away(node).x <= half.x && away(node).y <= half.y - 8)
  if (over !== undefined) return { parent: over.id, position: last(over.id), mark: boxOf(over), isLine: false }
  const { x, y, width, height } = frame
  if (at.x >= x && at.x <= x + width && at.y >= y && at.y <= y + height)
    return { parent: null, position: last(null), mark: { x, y, width, height }, isLine: false }
  const isDown = pulled.way === 'down',
    along = isDown ? 'x' : 'y',
    reach = isDown ? { x: 96, y: 55 } : { x: 120, y: 80 }
  const near = free
    .filter((node) => away(node).x <= reach.x && away(node).y <= reach.y)
    .sort((a, b) => away(a)[along] - away(b)[along])[0]
  if (near === undefined) return undefined
  const isAfter = at[along] > near[along],
    by = isAfter ? 1 : -1,
    box = boxOf(near)
  return {
    parent: near.parent,
    position: placeOf(free, near) + (isAfter ? 1 : 0),
    mark: isDown
      ? { ...box, x: near.x + by * (half.x + 12) - 2, width: 4 }
      : { ...box, y: near.y + by * 40 - 2, height: 4 },
    isLine: true,
  }
}
/** The edit for a branch that goes to another place. Nothing if it stands there already. */
export function moveTo(
  id: string,
  nodes: readonly Pick<Node, 'id' | 'parent'>[],
  node: Node,
  { parent, position }: Pick<Landing, 'parent' | 'position'>,
): readonly Command[] {
  const most = childrenOf(nodes, parent).length - (parent === node.parent ? 1 : 0)
  if (position < 0 || position > most || (parent === node.parent && position === placeOf(nodes, node))) return []
  return [{ edit: 'moveBranch', id, branch: node.id, parent, position }]
}
