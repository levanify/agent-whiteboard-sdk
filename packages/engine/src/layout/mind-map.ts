import { Result } from 'effect'
import { readAs } from '../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../kernel/define/refusal.ts'
import { type Branch, branchTree, foldedInto, type MapStyle } from '../model/branches.ts'
import { ancestry, type BoardReader, origin } from '../model/frame.ts'
import { objectId } from '../model/spatial-index.ts'
import type { Style } from '../model/style.ts'
import type { Region } from '../model/viewport.ts'
import { lettersOn, paletteOf } from './palette.ts'

interface Point {
  readonly x: number
  readonly y: number
}
/** Which way a branch grows from what it hangs on. */
type Way = 'right' | 'left' | 'down'
interface Node extends Branch, Point {
  readonly way: Way
  /** How many branches are folded into it. */
  readonly hides?: number
}
/** Half the width and the height of a branch. */
const half = { x: 84, y: 26 }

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
    return { item, depth, span, center: start + (span - 1) / 2 }
  })
}
interface Place {
  readonly item: Branch & { readonly hides?: number }
  readonly depth: number
  /** How many branches further along it stands than the first one. */
  readonly center: number
  readonly way: Way
}
/** Where the branches in sight stand, next to each other. */
function places(branches: readonly Branch[], layout: MapStyle['layout']): readonly Place[] {
  const into = foldedInto(branches),
    hides = new Map<string, number>()
  for (const at of into.values()) hides.set(at, (hides.get(at) ?? 0) + 1)
  const all = rows(branches.filter(({ id }) => !into.has(id))).map(({ item, ...row }) => {
    const count = hides.get(item.id)
    return { ...row, item: count === undefined ? item : { ...item, hides: count } }
  })
  const whole = all.reduce((sum, { depth, span }) => (depth === 1 ? sum + span : sum), 0)
  if (layout === 'down') return all.map((row) => ({ ...row, way: 'down', center: row.center - (whole - 1) / 2 }))
  if (layout !== 'both') return all.map((row) => ({ ...row, way: layout ?? 'right' }))
  let taken = 0,
    onRight = 0,
    way: Way = 'right'
  return all.map((row) => {
    if (row.depth === 1) {
      way = taken < whole / 2 ? 'right' : 'left'
      taken += row.span
      if (way === 'right') onRight = taken
    }
    return { ...row, way, center: way === 'right' ? row.center : row.center - onRight }
  })
}

interface MapFrame extends Point {
  readonly width: number
  readonly height: number
  readonly branches?: readonly Branch[] | undefined
  readonly mapStyle?: MapStyle | undefined
  readonly mapClip?: Region | undefined
  readonly style?: Partial<Style> | undefined
}
/** The first branches stand beside the frame or below it, however large it is. */
function positioned(root: Point & { readonly width: number; readonly height: number }, { way, depth, center }: Place) {
  if (way === 'down')
    return { x: root.x + center * 192, y: root.y + Math.max(110, root.height / 2 + 74) + (depth - 1) * 110 }
  const along = Math.max(240, root.width / 2 + 124) + (depth - 1) * 240
  return { x: way === 'left' ? root.x - along : root.x + along, y: root.y + center * 80 }
}
const middleOf = ({ x, y, width, height }: MapFrame) => ({ x: x + width / 2, y: y + height / 2, width, height })
/** The branches that are drawn. What is folded away has no place. */
export function mapNodes(frame: MapFrame): readonly Node[] {
  const root = middleOf(frame)
  return places(frame.branches ?? [], frame.mapStyle?.layout).map((place) => ({
    ...place.item,
    ...positioned(root, place),
    way: place.way,
  }))
}
/** What a branch takes up, with the number of those that are folded into it. */
export function branchBox({ x, y, way, hides }: Pick<Node, 'x' | 'y' | 'way' | 'hides'>): Region {
  const wide = hides === undefined ? 0 : 4 + pill(hides).width
  return {
    left: x - half.x - (way === 'left' ? wide : 0),
    right: x + half.x + (way === 'right' ? wide : 0),
    top: y - half.y,
    bottom: y + half.y + (hides !== undefined && way === 'down' ? 22 : 0),
  }
}
const pill = (hides: number) => ({ width: 12 + 8 * String(hides).length, height: 18 })
/** The number beside a folded branch, from the middle of that one. */
function badgeOf({ way, hides }: Node) {
  if (hides === undefined) return undefined
  const { width, height } = pill(hides),
    x = way === 'down' ? 0 : (half.x + 4 + width / 2) * (way === 'left' ? -1 : 1),
    y = way === 'down' ? half.y + 4 + height / 2 : 0
  return { says: String(hides), x, y, box: { x: x - width / 2, y: y - height / 2, width, height, rx: height / 2 } }
}

/** The corners of a line, and for a curve the points that pull it. */
function lineOf({ x, y, way }: Pick<Node, 'x' | 'y' | 'way'>, from: Point, line: MapStyle['line']): readonly Point[] {
  const side = way === 'left' ? -1 : 1,
    to = way === 'down' ? { x, y: y - half.y } : { x: x - side * half.x, y }
  if (line === 'straight') return [from, to]
  if (way === 'down') {
    const at = line === 'curved' ? (from.y + to.y) / 2 : to.y - 20
    return [from, { x: from.x, y: at }, { x: to.x, y: at }, to]
  }
  const at = line === 'curved' ? (from.x + to.x) / 2 : to.x - side * 20
  return [from, { x: at, y: from.y }, { x: at, y: to.y }, to]
}
const tidy = (value: number): number => Math.round(value * 100) / 100
/** The line to a branch with its arrow, from the middle of the branch. */
function pathOf(node: Node, points: readonly Point[], line: MapStyle['line']): string {
  const [from, first, second, last] = points.map(({ x, y }) => ({ x: x - node.x, y: y - node.y })),
    to = last ?? first
  if (from === undefined || first === undefined || to === undefined) return ''
  const before = line === 'straight' || second === undefined ? from : second,
    long = Math.hypot(to.x - before.x, to.y - before.y) || 1,
    [ux, uy] = [(to.x - before.x) / long, (to.y - before.y) / long]
  const wing = (side: 1 | -1) => `${tidy(to.x - 7 * ux + side * 4 * uy)} ${tidy(to.y - 7 * uy - side * 4 * ux)}`
  const start = `M${from.x} ${from.y}`,
    arrow = `M${wing(1)}L${to.x} ${to.y}L${wing(-1)}`
  if (line === 'straight' || second === undefined) return `${start}L${to.x} ${to.y}${arrow}`
  if (line === 'curved') return `${start}C${first.x} ${first.y} ${second.x} ${second.y} ${to.x} ${to.y}${arrow}`
  return node.way === 'down'
    ? `${start}V${first.y}H${to.x}V${to.y}${arrow}`
    : `${start}H${first.x}V${to.y}H${to.x}${arrow}`
}

export function mapDiagram(frame: MapFrame, region: Region) {
  const root = middleOf(frame),
    line = frame.mapStyle?.line,
    parents = new Map<Branch['parent'], Point & { readonly colour?: string | undefined }>([[null, root]])
  const clip = frame.mapClip
  return mapNodes(frame).flatMap((node) => {
    const parent = parents.get(node.parent)
    if (!parent) return []
    const { x, y, way } = node,
      colour = node.colour ?? parent.colour
    parents.set(node.id, { x, y, colour })
    if (
      clip &&
      (x - half.x < clip.left || x + half.x > clip.right || y - half.y < clip.top || y + half.y > clip.bottom)
    )
      return []
    const reach = node.parent === null ? { x: frame.width / 2, y: frame.height / 2 } : half,
      from =
        way === 'down'
          ? { x: parent.x, y: parent.y + reach.y }
          : { x: parent.x + (way === 'left' ? -reach.x : reach.x), y: parent.y }
    const points = lineOf(node, from, line),
      to = points.at(-1) ?? from
    const linked = !clip || (from.x >= clip.left && from.x <= clip.right && from.y >= clip.top && from.y <= clip.bottom)
    const box = branchBox(node)
    const visible =
      box.right >= region.left && box.left <= region.right && box.bottom >= region.top && box.top <= region.bottom
    const drawsLine =
      linked &&
      Math.min(from.x, to.x) <= region.right &&
      Math.max(from.x, to.x) >= region.left &&
      Math.min(from.y, to.y) <= region.bottom &&
      Math.max(from.y, to.y) >= region.top
    if (!visible && !drawsLine) return []
    const label = Array.from(node.label.replace(/\s+/g, ' ')),
      most = node.bold === true ? 19 : 20
    const preview = label.length > most ? label.slice(0, most - 1).join('') + '…' : label.join('')
    const { branch, ink, family } = paletteOf(
      colour === undefined ? frame.style : { ...frame.style, accent: colour as NonNullable<Style['accent']> },
    )
    const look = { ...branch, ink, family, onStroke: lettersOn(branch.stroke, '#ffffff') }
    const path = drawsLine ? pathOf(node, points, line) : undefined
    return [{ node, visible, preview, path, points, look, badge: badgeOf(node) }]
  })
}

export function mindMap(session: { readonly reader: BoardReader | undefined }, id: string) {
  const key = readAs(objectId, id)
  let previous = new Map<Branch['id'], Node>()
  let source: readonly Branch[] | undefined
  let layout: MapStyle['layout']
  let positions = places([], undefined)
  function layOut() {
    if (Result.isFailure(key)) return refuse('invalid', 'Choose a frame ID')
    const state = session.reader
    const frame = state?.frames.get(key.success)
    if (state === undefined || frame === undefined) return refuse('deleted', 'Open an existing map')
    const parents = ancestry(state, frame.id)
    if (isRefusal(parents)) return parents
    const point = origin(parents)
    const root = { id: frame.id, label: frame.label, x: point.x + frame.width / 2, y: point.y + frame.height / 2 }
    if (frame.branches !== source || frame.mapStyle?.layout !== layout) {
      source = frame.branches
      layout = frame.mapStyle?.layout
      positions = places(source ?? [], layout)
    }
    const current = new Map<Branch['id'], Node>(),
      changed: string[] = []
    for (const place of positions) {
      const { item, way } = place,
        node = { ...item, ...positioned({ ...root, width: frame.width, height: frame.height }, place), way },
        prior = previous.get(item.id)
      if (JSON.stringify(prior) === JSON.stringify(node)) current.set(item.id, prior ?? node)
      else {
        current.set(item.id, Object.freeze(node))
        changed.push(item.id)
      }
    }
    const removed = Array.from(previous.keys()).filter((item) => !current.has(item))
    previous = current
    return { root, nodes: Array.from(current.values()), changed, removed }
  }
  return Object.freeze({ layout: layOut })
}
