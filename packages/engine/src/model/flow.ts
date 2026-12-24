import { isRefusal, refuse } from '../kernel/define/refusal.ts'
import { listOf, record } from '../kernel/define/ids.ts'
import { type Context } from '../kernel/define/edit.ts'
import { z } from 'zod'
import { connector, edgeLabel } from './connector.ts'
import { distance, frame, label } from './frame.ts'

const contents = Object.freeze({ frames: listOf(frame), edges: listOf(connector) })
export const imported = record({ insert: z.literal(true), ...contents })
export const graphChange = record({ insert: z.boolean(), ...contents })
export type GraphChange = z.output<typeof graphChange>
interface Node {
  readonly id: string
  readonly label: string | undefined
  readonly decision: boolean
}
interface Link {
  readonly from: string
  readonly to: string
  readonly label: string
}
const invalid = () =>
  refuse('invalid', 'Supply a finite flow with unique definitions and at most 1000 nodes and 1000 links')
const unsupported = () =>
  refuse('unsupported', 'Use an acyclic LR, TD or TB flow with rectangles, decisions and directed links')

function node(text: string): Node | undefined {
  const match = /^([A-Za-z_][A-Za-z_0-9]*)(?:\[([^[\]<>]+)\]|\{([^{}<>]+)\})?$/.exec(text.trim())
  const id = match?.[1]
  if (id === undefined) return undefined
  return { id, label: match?.[2] ?? match?.[3], decision: match?.[3] !== undefined }
}

function parse(source: string) {
  if (/^\s*;|;\s*;/.test(source)) return invalid()
  const lines = source
    .split(/[;\r\n]/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
  const header = lines.shift()
  if (header === undefined) return invalid()
  const direction = /^(?:flowchart|graph)\s+(LR|TD|TB)$/.exec(header)?.[1]
  if (direction === undefined) return unsupported()
  const nodes = new Map<string, Node>(),
    links: Link[] = []
  for (const line of lines) {
    let previous: Node | undefined
    for (const step of line.split('-->')) {
      const token = step.trim()
      const end = token.startsWith('|') ? token.indexOf('|', 1) : -1
      if (end >= 0 && previous === undefined) return unsupported()
      const item = node(token.slice(end + 1))
      if (item === undefined) return unsupported()
      if (
        item.label?.trim() === '' ||
        (end >= 0 && (token.slice(1, end).trim() === '' || /[<>]/.test(token.slice(1, end))))
      )
        return invalid()
      const prior = nodes.get(item.id)
      if (
        prior?.label !== undefined &&
        item.label !== undefined &&
        (item.label !== prior.label || item.decision !== prior.decision)
      )
        return invalid()
      if (prior === undefined || item.label !== undefined) nodes.set(item.id, item)
      if (previous !== undefined) {
        if (previous.id === item.id) return invalid()
        links.push({ from: previous.id, to: item.id, label: end < 0 ? '' : token.slice(1, end) })
      }
      if (nodes.size > 1000 || links.length > 1000) return invalid()
      previous = item
    }
  }
  return nodes.size === 0 ? invalid() : { nodes, links, horizontal: direction === 'LR' }
}

function layers(nodes: ReadonlyMap<string, Node>, links: readonly Link[]) {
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
  return queue.length === nodes.size ? rank : unsupported()
}

export function flow(source: string, x: number, y: number, context: Context) {
  const graph = parse(source)
  if (isRefusal(graph)) return graph
  const { nodes, links, horizontal } = graph
  const ranks = layers(nodes, links)
  if (isRefusal(ranks)) return ranks
  const offsets = new Map<number, number>()
  const frames = Array.from(nodes.values(), (item) => {
    const rank = ranks.get(item.id) ?? 0
    const offset = offsets.get(rank) ?? 0
    offsets.set(rank, offset + 1)
    return {
      x: x + (horizontal ? rank : offset) * 240,
      y: y + (horizontal ? offset : rank) * 140,
      width: 160,
      height: 80,
      parent: null,
      label: item.label ?? item.id,
      clip: false,
      locked: false,
      style: {
        preset: item.decision ? 'diamond' : 'rect',
        fill: '#FFFFFF',
        colour: '#202124',
        size: 14,
        bold: false,
        italic: false,
      },
    }
  })
  for (const item of frames) {
    if (
      !distance.safeParse(item.x).success ||
      !distance.safeParse(item.y).success ||
      !label.safeParse(item.label).success
    )
      return invalid()
  }
  if (links.some((link) => !edgeLabel.safeParse(link.label).success)) return invalid()
  const next = (prefix: string) => prefix + context.ids.next().replace(/[^a-zA-Z0-9]/g, '')
  const ids = new Map(Array.from(nodes.keys(), (id) => [id, next('b_')]))
  const keys = Array.from(ids.values())
  const result = imported.safeParse({
    insert: true,
    frames: frames.map((item, index) => ({ ...item, id: keys[index] })),
    edges: links.map((link) => ({
      id: next('e_'),
      label: link.label,
      from: { id: ids.get(link.from), side: horizontal ? 'right' : 'bottom' },
      to: { id: ids.get(link.to), side: horizontal ? 'left' : 'top' },
    })),
  })
  return result.success ? result.data : invalid()
}
