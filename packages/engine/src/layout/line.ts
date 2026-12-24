import type { Point } from '../model/connector.ts'

const far = (a: Point, b: Point): number => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2)
const lengthOf = (points: readonly Point[]): number =>
  points.reduce((sum, point, i) => sum + far(points[i - 1] ?? point, point), 0)

/** The point at a share of the length of a line, from 0 to 1. */
export function pointAlong(points: readonly Point[], share: number): Point {
  let left = lengthOf(points) * share,
    last = points[0] ?? { x: 0, y: 0 }
  for (const point of points.slice(1)) {
    const step = far(last, point)
    if (step > 0 && step >= left)
      return { x: last.x + ((point.x - last.x) * left) / step, y: last.y + ((point.y - last.y) * left) / step }
    left -= step
    last = point
  }
  return last
}
/** The place on a line that is nearest to a point: how far away it is, and at which share of the length. */
export function nearestOn(points: readonly Point[], to: Point) {
  const whole = lengthOf(points)
  let best = { distance: Infinity, share: 0 },
    passed = 0,
    last = points[0]
  for (const point of points) {
    const start = last ?? point,
      step = far(start, point),
      along =
        step === 0
          ? 0
          : ((to.x - start.x) * (point.x - start.x) + (to.y - start.y) * (point.y - start.y)) / (step * step),
      part = Math.max(0, Math.min(1, along)),
      distance = far(to, { x: start.x + (point.x - start.x) * part, y: start.y + (point.y - start.y) * part })
    if (distance < best.distance) best = { distance, share: whole === 0 ? 0 : (passed + part * step) / whole }
    passed += step
    last = point
  }
  return best
}

type Curve = readonly [Point, Point, Point, Point]
/** A smooth line through all stops. It leaves the first and reaches the last the way the two directions say. */
export function curvesThrough(stops: readonly Point[], leaves: Point, arrives: Point): readonly Curve[] {
  const reach = (a: Point, b: Point) => Math.max(far(a, b) / 2, Math.min(24, far(a, b)))
  return stops.slice(1).map((to, i) => {
    const from = stops[i] ?? to,
      before = stops[i - 1],
      after = stops[i + 2]
    // Through a bend it goes the way from the stop before to the stop after.
    const through = (a: Point, b: Point, share: number): Point => {
      const whole = far(a, b)
      return whole === 0
        ? { x: 0, y: 0 }
        : { x: ((b.x - a.x) / whole) * far(from, to) * share, y: ((b.y - a.y) / whole) * far(from, to) * share }
    }
    const out =
        before === undefined
          ? { x: leaves.x * reach(from, to), y: leaves.y * reach(from, to) }
          : through(before, to, 1 / 3),
      into =
        after === undefined
          ? { x: arrives.x * reach(from, to), y: arrives.y * reach(from, to) }
          : through(from, after, 1 / 3)
    return [from, { x: from.x + out.x, y: from.y + out.y }, { x: to.x - into.x, y: to.y - into.y }, to]
  })
}
const pieces = 24
export function pointsOf([a, b, c, d]: Curve): readonly Point[] {
  return Array.from({ length: pieces + 1 }, (_, i) => {
    const t = i / pieces,
      u = 1 - t
    const at = (axis: 'x' | 'y') =>
      u * u * u * a[axis] + 3 * u * u * t * b[axis] + 3 * u * t * t * c[axis] + t * t * t * d[axis]
    return { x: at('x'), y: at('y') }
  })
}

interface Way {
  readonly cost: number
  readonly heading: Point | undefined
  readonly legs: readonly (readonly Point[])[]
}
/** Goes from stop to stop along the grid with as few turns as it can. One leg for each stop after the first. */
export function squared(stops: readonly Point[]): readonly (readonly Point[])[] {
  const [first, ...others] = stops
  if (first === undefined) return []
  let from = first,
    ways: readonly Way[] = [{ cost: 0, heading: undefined, legs: [] }]
  for (const to of others) {
    const start = from,
      isStraight = start.x === to.x || start.y === to.y
    const legs = isStraight
      ? [[start, to]]
      : [
          [start, { x: to.x, y: start.y }, to],
          [start, { x: start.x, y: to.y }, to],
        ]
    ways = legs.map((leg) => ways.map((way) => onward(way, leg)).reduce((a, b) => (b.cost < a.cost ? b : a)))
    from = to
  }
  return ways.reduce((a, b) => (b.cost < a.cost ? b : a)).legs
}
function onward({ cost, heading, legs }: Way, leg: readonly Point[]): Way {
  let last = leg[0],
    sum = cost,
    now = heading
  for (const point of leg) {
    const next = { x: Math.sign(point.x - (last ?? point).x), y: Math.sign(point.y - (last ?? point).y) }
    last = point
    if (next.x === 0 && next.y === 0) continue
    // Turning costs one, and going back over itself is worse than any number of turns there can be.
    if (now !== undefined)
      sum += next.x === now.x && next.y === now.y ? 0 : next.x === -now.x && next.y === -now.y ? 1000 : 1
    now = next
  }
  return { cost: sum, heading: now, legs: [...legs, leg] }
}
