import { Schema } from 'effect'
import { listOf, record } from '../kernel/define/ids.ts'
import { connector } from './connector.ts'
import { frame } from './frame.ts'

const contents = Object.freeze({ frames: listOf(frame), edges: listOf(connector) })
/** New frames never name an owner or who reacted: a browser could otherwise sign them as somebody else. */
export const imported = record({ insert: Schema.Literal(true), ...contents }).check(
  Schema.makeFilter(({ frames }) =>
    frames.every((item) => item.noteOwner === undefined && item.reactions === undefined),
  ),
)
export const graphChange = record({ insert: Schema.Boolean, ...contents })
export type GraphChange = typeof graphChange.Type
/** How many steps each node is from the start, or nothing if the links go round in a circle. */
export function layers(
  nodes: ReadonlyMap<string, unknown>,
  links: readonly { readonly from: string; readonly to: string }[],
) {
  const children = new Map<string, string[]>(),
    incoming = new Map<string, number>()
  for (const link of links) {
    const next = children.get(link.from) ?? []
    next.push(link.to)
    children.set(link.from, next)
    incoming.set(link.to, (incoming.get(link.to) ?? 0) + 1)
  }
  const queue = Array.from(nodes.keys()).filter((id) => !incoming.has(id))
  const rank = new Map<string, number>()
  for (const id of queue) {
    for (const child of children.get(id) ?? []) {
      const remaining = (incoming.get(child) ?? 0) - 1
      incoming.set(child, remaining)
      rank.set(child, Math.max(rank.get(child) ?? 0, (rank.get(id) ?? 0) + 1))
      if (remaining === 0) queue.push(child)
    }
  }
  return queue.length === nodes.size ? rank : undefined
}
