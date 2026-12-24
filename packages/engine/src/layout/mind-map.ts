import { isRefusal, refuse } from '../kernel/define/refusal.ts'
import { branchTree, type Branch } from '../model/branches.ts'
import { ancestry, origin, type BoardReader } from '../model/frame.ts'
import type { Region } from '../model/viewport.ts'
import { objectId } from '../model/spatial-index.ts'

interface Node extends Branch {
  readonly x: number
  readonly y: number
}

function rows(branches: readonly Branch[]) {
  const order = branchTree(branches)
  const spans = new Map<Branch['parent'], number>()
  for (let i = order.length - 1; i >= 0; i--) {
    const item = order[i]?.item
    if (item === undefined) continue
    spans.set(item.parent, (spans.get(item.parent) ?? 0) + (spans.get(item.id) ?? 1))
  }
  const offsets = new Map<Branch['parent'], number>()
  return order.map(({ item, depth }) => {
    const start = offsets.get(item.parent) ?? 0,
      span = spans.get(item.id) ?? 1
    offsets.set(item.id, start)
    offsets.set(item.parent, start + span)
    return { item, depth, center: start + (span - 1) / 2 }
  })
}

interface Point {
  readonly x: number
  readonly y: number
}
interface MapFrame extends Point {
  readonly width: number
  readonly height: number
  readonly branches?: readonly Branch[] | undefined
  readonly mapClip?: Region | undefined
}
function positioned(root: Point, depth: number, center: number) {
  return { x: root.x + depth * 240, y: root.y + center * 80 }
}
export function mapNodes(frame: MapFrame) {
  const root = { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 }
  return rows(frame.branches ?? []).map(({ item, depth, center }) => ({ ...item, ...positioned(root, depth, center) }))
}

export function mapDiagram(frame: MapFrame, region: Region) {
  const nodes = mapNodes(frame)
  const parents = new Map<Branch['parent'], Point>([
    [null, { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 }],
  ])
  const clip = frame.mapClip
  return nodes.flatMap((node) => {
    parents.set(node.id, node)
    const parent = parents.get(node.parent)
    if (!parent) return []
    const { x, y } = node
    if (clip && (x - 84 < clip.left || x + 84 > clip.right || y - 26 < clip.top || y + 26 > clip.bottom)) return []
    const fromX = parent.x + (node.parent === null ? Math.min(frame.width / 2, 126) : 84)
    const fromY = parent.y
    const linked = !clip || (fromX >= clip.left && fromX <= clip.right && fromY >= clip.top && fromY <= clip.bottom)
    const visible = x + 84 >= region.left && x - 84 <= region.right && y + 26 >= region.top && y - 26 <= region.bottom
    const line =
      linked &&
      fromX <= region.right &&
      x - 84 >= region.left &&
      Math.min(y, fromY) <= region.bottom &&
      Math.max(y, fromY) >= region.top
    if (!visible && !line) return []
    const label = Array.from(node.label.replace(/\s+/g, ' '))
    const preview = label.length > 20 ? label.slice(0, 19).join('') + '…' : label.join('')
    const path = line ? 'M' + (fromX - x) + ' ' + (fromY - y) + 'H-104V0H-84M-91 -4L-84 0L-91 4' : undefined
    return [{ node, visible, preview, path }]
  })
}

export function mindMap(session: { readonly reader: BoardReader | undefined }, id: string) {
  const key = objectId.safeParse(id)
  let previous = new Map<Branch['id'], Node>()
  let source: readonly Branch[] | undefined
  let positions = rows([])
  function layout() {
    if (!key.success) return refuse('invalid', 'Choose a frame ID')
    const state = session.reader
    const frame = state?.frames.get(key.data)
    if (state === undefined || frame === undefined) return refuse('deleted', 'Open an existing map')
    const parents = ancestry(state, frame.id)
    if (isRefusal(parents)) return parents
    const point = origin(parents)
    const root = { id: frame.id, label: frame.label, x: point.x + frame.width / 2, y: point.y + frame.height / 2 }
    if (frame.branches !== source) {
      source = frame.branches
      positions = rows(source ?? [])
    }
    const current = new Map<Branch['id'], Node>(),
      changed: string[] = []
    for (const { item, depth, center } of positions) {
      const { x, y } = positioned(root, depth, center)
      const prior = previous.get(item.id)
      if (prior?.x === x && prior.y === y && prior.parent === item.parent && prior.label === item.label) {
        current.set(item.id, prior)
      } else {
        current.set(item.id, Object.freeze({ ...item, x, y }))
        changed.push(item.id)
      }
    }
    const removed = Array.from(previous.keys()).filter((item) => !current.has(item))
    previous = current
    return { root, nodes: Array.from(current.values()), changed, removed }
  }
  return Object.freeze({ layout })
}
