import { type LineWithHeads, withHeads } from '../drawing/layout/arrow-heads.ts'
import { type Refusal, refuse } from '../kernel/define/refusal.ts'
import { type Connector, edgeId } from '../model/connector.ts'
import { type BoardReader, type FrameId, scene } from '../model/frame.ts'

interface Point {
  readonly x: number
  readonly y: number
}
interface Box extends Point {
  readonly width: number
  readonly height: number
}
interface Route {
  readonly id: string
  readonly semantic: Connector['semantic']
  readonly points: readonly Point[]
  readonly origin: Point
  readonly arrow: LineWithHeads
  readonly label: Point & { readonly text: string }
}

function port(box: Box, side: Connector['from']['side']) {
  const cx = box.x + box.width / 2,
    cy = box.y + box.height / 2
  switch (side) {
    case 'top':
      return [
        { x: cx, y: box.y },
        { x: cx, y: box.y - 8 },
      ] as const
    case 'bottom':
      return [
        { x: cx, y: box.y + box.height },
        { x: cx, y: box.y + box.height + 8 },
      ] as const
    case 'left':
      return [
        { x: box.x, y: cy },
        { x: box.x - 8, y: cy },
      ] as const
    case 'right':
      return [
        { x: box.x + box.width, y: cy },
        { x: box.x + box.width + 8, y: cy },
      ] as const
  }
}

/** More than any way round could cost. */
const overObstacle = 1e9
function crosses(a: Point, b: Point, box: Box) {
  return (
    Math.min(a.x, b.x) < box.x + box.width &&
    Math.max(a.x, b.x) > box.x &&
    Math.min(a.y, b.y) < box.y + box.height &&
    Math.max(a.y, b.y) > box.y
  )
}

function route(edge: Connector, source: Box, target: Box, obstacles: readonly Box[]): Route {
  const link = edge.semantic
  const attach = (box: Box, side: Connector['from']['side']) => {
    if (link?.kind !== 'message') return port(box, side)
    const x = box.x + box.width / 2,
      y = box.y + 60 + 36 * link.order
    return [
      { x, y },
      { x: x + (side === 'right' ? 8 : -8), y },
    ] as const
  }
  const [start, a] = attach(source, edge.from.side),
    [finish, b] = attach(target, edge.to.side)
  let top = Math.min(a.y, b.y),
    bottom = Math.max(a.y, b.y),
    left = Math.min(a.x, b.x),
    right = Math.max(a.x, b.x)
  for (const box of obstacles) {
    top = Math.min(top, box.y)
    bottom = Math.max(bottom, box.y + box.height)
    left = Math.min(left, box.x)
    right = Math.max(right, box.x + box.width)
  }
  const paths = [
    [{ x: a.x, y: b.y }],
    [{ x: b.x, y: a.y }],
    ...[top - 8, bottom + 8, (a.y + b.y) / 2].map((y) => [
      { x: a.x, y },
      { x: b.x, y },
    ]),
    ...[left - 8, right + 8, (a.x + b.x) / 2].map((x) => [
      { x, y: a.y },
      { x, y: b.y },
    ]),
  ]
  let best: readonly Point[] = [start, finish],
    score = Infinity
  let middle: Point = a
  for (const path of paths) {
    const points = [start]
    let cost = 0,
      longest = 0,
      label = a
    for (const point of [a, ...path, b, finish]) {
      const prior = points.at(-1) ?? start
      const distance = Math.abs(prior.x - point.x) + Math.abs(prior.y - point.y)
      if (distance === 0) continue
      // An arrow goes round what is in its way. With no way round it goes straight over it, but it always shows.
      if (link?.kind !== 'message') cost += overObstacle * obstacles.filter((box) => crosses(prior, point, box)).length
      if (distance > longest) {
        longest = distance
        label = { x: (prior.x + point.x) / 2, y: (prior.y + point.y) / 2 }
      }
      cost += distance + 1
      points.push(point)
    }
    if (cost < score) {
      best = points
      score = cost
      middle = label
    }
  }
  const path = best.map((p, i) => (i === 0 ? 'M' : 'L') + (p.x - start.x) + ' ' + (p.y - start.y)).join('')
  const arrow = withHeads(path, 2, undefined, { kind: 'triangle', width: 'med', length: 'med' })
  return { id: edge.id, semantic: link, origin: start, points: best, arrow, label: { ...middle, text: edge.label } }
}

export const counts = Object.freeze({ one: '1', zeroOrOne: '0..1', oneOrMany: '1..*', zeroOrMany: '0..*' })
export function semanticLabels({ points, origin, label, semantic }: Route) {
  if (semantic === undefined) return []
  if (semantic.kind !== 'er')
    return [
      {
        x: label.x - origin.x,
        y: label.y - origin.y + 15,
        text: semantic.kind === 'message' ? String(semantic.order + 1) : semantic.kind,
      },
    ]
  const end = points.at(-1) ?? origin
  const mark = (at: Point, near: Point | undefined, text: string) => ({
    x: at.x - origin.x + Math.sign((near ?? at).x - at.x) * 18,
    y: at.y - origin.y + ((near ?? at).y < at.y ? -10 : 16),
    text,
  })
  return [mark(origin, points.at(1), counts[semantic.from]), mark(end, points.at(-2), counts[semantic.to])]
}

export function connectorAt(state: BoardReader, id: string) {
  const parsed = edgeId.safeParse(id)
  return parsed.success ? state.edges.get(parsed.data) : undefined
}

export function routeEach(
  edges: Iterable<Connector>,
  frames: readonly (Box & { readonly id: FrameId; readonly parent: FrameId | null })[],
) {
  const boxes = new Map(frames.map((frame) => [frame.id, frame]))
  const result: { readonly edge: Connector; readonly path: Route | Refusal }[] = []
  for (const edge of edges) {
    const source = boxes.get(edge.from.id),
      target = boxes.get(edge.to.id)
    if (source === undefined || target === undefined) {
      result.push({ edge, path: refuse('deleted', 'Choose existing endpoints') })
      continue
    }
    const containers = new Set<FrameId>()
    for (const endpoint of [source, target]) {
      let parent = endpoint.parent
      while (parent !== null && !containers.has(parent)) {
        containers.add(parent)
        parent = boxes.get(parent)?.parent ?? null
      }
    }
    const obstacles = containers.size === 0 ? frames : frames.filter((frame) => !containers.has(frame.id))
    result.push({ edge, path: route(edge, source, target, obstacles) })
  }
  return result
}

export function routes(state: BoardReader | undefined): readonly Route[] | Refusal {
  if (state === undefined) return refuse('deleted', 'Open the board before routing')
  const result: Route[] = []
  for (const { path } of routeEach(state.edges.values(), scene(state))) {
    if ('refused' in path) return path
    result.push(path)
  }
  return result
}
