import { expect, test } from 'vitest'
import { mustBe } from '../kernel/define/must-be.ts'
import { type Connector, connector } from '../model/connector.ts'
import type { FrameId } from '../model/frame.ts'
import type { Placed } from './obstacles.ts'
import { Router, routeEach } from './routes.ts'

let seed = 11
const random = (most: number): number => {
  seed = (seed * 48271) % 2147483647
  return seed % most
}
const pick = <Item>(items: readonly Item[]): Item => items[random(items.length)] as Item
const sides = ['auto', 'left', 'right', 'top', 'bottom'] as const

/** Frames of which every fifth holds the next two, and every kind of connector between them. */
function board(size: number) {
  const frames = Array.from({ length: size }, (_, i): Placed => {
    const isParent = i % 5 === 0
    return {
      id: `b_${i}` as FrameId,
      parent: i % 5 === 1 || i % 5 === 2 ? (`b_${i - (i % 5)}` as FrameId) : null,
      x: random(2000),
      y: random(1500),
      width: isParent ? 300 : 60 + random(80),
      height: isParent ? 200 : 40 + random(60),
    }
  })
  const end = () =>
    random(8) === 0 ? { x: random(2000), y: random(1500) } : { id: `b_${random(size)}`, side: pick(sides) }
  const edges = Array.from({ length: size }, (_, i): Connector => {
    const line = pick(['elbow', 'elbow', 'elbow', 'curved', 'straight'] as const)
    const bends = random(6) === 0 ? { via: [{ x: random(200), y: random(200) }] } : {}
    return mustBe(connector, { id: `e_${i}`, from: end(), to: end(), label: '', line, ...bends })
  })
  return { frames, edges }
}

test('lines kept from before are the same as lines drawn anew, whatever moves, comes or goes', {
  timeout: 120_000,
}, () => {
  for (let round = 0; round < 12; round++) {
    let { frames, edges } = board(60)
    const router = new Router()
    router.route(edges, frames)
    for (let turn = 0; turn < 40; turn++) {
      const at = random(frames.length),
        act = random(11)
      if (act === 0) frames = frames.toSpliced(at, 1)
      else if (act === 1)
        frames = [...frames, { ...(frames[at] as Placed), id: `b_new${turn}` as FrameId, x: random(2600) - 300 }]
      else if (act === 2) edges = edges.toSpliced(random(edges.length), 1, board(60).edges[at % 60] as Connector)
      else if (act === 3) frames = frames.with(at, { ...(frames[at] as Placed), width: 20 + random(900) })
      else if (act === 10)
        frames = frames.with(at, { ...(frames[at] as Placed), style: { preset: pick(['rect', 'diamond', 'ellipse']) } })
      else if (act === 4) frames = frames.with(at, { ...(frames[at] as Placed), parent: null })
      else {
        const far = act > 8 ? 3000 : 120,
          x = random(far) - far / 2,
          y = random(far) - far / 2
        const { id } = frames[at] as Placed
        frames = frames.map((one) =>
          one.id === id || one.parent === id ? { ...one, x: one.x + x, y: one.y + y } : one,
        )
      }
      edges = [...new Map(edges.map((edge) => [edge.id, edge])).values()]
      expect(router.route(edges, frames)).toMatchObject(
        routeEach(edges, frames).map(({ edge, path }) => ({ edge, path })),
      )
    }
  }
})

type At = { readonly x: number; readonly y: number }
/** The rule for an elbow in its simplest form: of twelve ways, the shortest with the fewest corners over the fewest of all frames. */
function plainWay({ from, to }: Connector, frames: readonly Placed[], ends: { readonly from: At; readonly to: At }) {
  const byId = new Map<string, Placed>(frames.map((frame) => [frame.id, frame]))
  const boxOf = (end: Connector['from']) =>
    'id' in end ? (byId.get(end.id) as Placed) : { x: end.x, y: end.y, width: 0, height: 0 }
  const [source, target] = [boxOf(from), boxOf(to)]
  // Where the ends share a side is tested in spread-ends.test.ts. Here only the way between them counts.
  const attached = (end: Connector['from'], own: typeof source, next: typeof source, at: At) => {
    if (!('id' in end)) return { at, out: at }
    const room = {
      right: next.x - own.x - own.width,
      left: own.x - next.x - next.width,
      bottom: next.y - own.y - own.height,
      top: own.y - next.y - next.height,
    }
    const order = ['right', 'left', 'bottom', 'top'] as const,
      side = end.side === 'auto' ? order.reduce((best, one) => (room[one] > room[best] ? one : best)) : end.side,
      x = side === 'left' ? -1 : side === 'right' ? 1 : 0,
      y = side === 'top' ? -1 : side === 'bottom' ? 1 : 0
    if (x !== 0) expect(at.x).toBe(own.x + own.width / 2 + (x * own.width) / 2)
    else expect(at.y).toBe(own.y + own.height / 2 + (y * own.height) / 2)
    return { at, out: { x: at.x + x * 8, y: at.y + y * 8 } }
  }
  const start = attached(from, source, target, ends.from),
    finish = attached(to, target, source, ends.to),
    [a, b] = [start.out, finish.out]
  const holding = new Set<string>()
  for (const end of [from, to]) {
    let up = 'id' in end ? byId.get(end.id)?.parent : null
    while (up) {
      holding.add(up)
      up = byId.get(up)?.parent
    }
  }
  const isIn = ({ x, y }: At, box: Placed) =>
    x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height
  const others = frames.filter(
    (box) => !holding.has(box.id) && ![from, to].some((end) => !('id' in end) && isIn(end, box)),
  )
  const top = Math.min(a.y, b.y, ...others.map((box) => box.y)) - 8,
    bottom = Math.max(a.y, b.y, ...others.map((box) => box.y + box.height)) + 8,
    left = Math.min(a.x, b.x, ...others.map((box) => box.x)) - 8,
    right = Math.max(a.x, b.x, ...others.map((box) => box.x + box.width)) + 8
  const level = (y: number) => [
      { x: a.x, y },
      { x: b.x, y },
    ],
    upright = (x: number) => [
      { x, y: a.y },
      { x, y: b.y },
    ]
  const isCorner = (p: At, i: number, all: readonly At[]) => {
    const [before, after] = [all[i - 1], all[i + 1]]
    if (before === undefined || after === undefined) return true
    return (
      Math.sign(p.x - before.x) !== Math.sign(after.x - p.x) || Math.sign(p.y - before.y) !== Math.sign(after.y - p.y)
    )
  }
  const ways = [
    ...[0.5, 0.25, 0.75].map((share) => level(a.y + (b.y - a.y) * share)),
    level(top),
    level(bottom),
    ...[0.5, 0.25, 0.75].map((share) => upright(a.x + (b.x - a.x) * share)),
    upright(left),
    upright(right),
    [{ x: a.x, y: b.y }],
    [{ x: b.x, y: a.y }],
  ].map((middle) =>
    [start.at, a, ...middle, b, finish.at]
      .filter((p, i, all) => p.x !== all[i - 1]?.x || p.y !== all[i - 1]?.y)
      .filter(isCorner),
  )
  const costOf = (points: readonly At[]) =>
    points.slice(1).reduce((cost, p, i) => {
      const q = points[i] as At,
        over = others.filter(
          (box) =>
            Math.min(p.x, q.x) < box.x + box.width &&
            Math.max(p.x, q.x) > box.x &&
            Math.min(p.y, q.y) < box.y + box.height &&
            Math.max(p.y, q.y) > box.y,
        )
      return cost + Math.abs(p.x - q.x) + Math.abs(p.y - q.y) + 1 + 1e9 * over.length
    }, 0)
  return ways.reduce((best, one) => (costOf(one) < costOf(best) ? one : best))
}
test('each elbow goes where it would go if every frame were looked at', () => {
  for (let round = 0; round < 40; round++) {
    const { frames, edges } = board(10 + round),
      elbows = edges.filter(
        ({ line, via, from, to }) =>
          line === 'elbow' && via === undefined && !('id' in from && 'id' in to && from.id === to.id),
      )
    // One by one, as lines that would lie on each other give way.
    for (const { edge, path } of elbows.flatMap((one) => routeEach([one], frames, elbows))) {
      const points = 'points' in path ? path.points : [],
        [from, to] = [points[0], points.at(-1)]
      if (from === undefined || to === undefined) throw new Error('A line has two ends')
      expect(points).toEqual(plainWay(edge, frames, { from, to }))
    }
  }
})
