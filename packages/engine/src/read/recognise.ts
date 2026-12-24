import { fromLine, type Point } from '../model/line.ts'

interface Box extends Point {
  readonly width: number
  readonly height: number
}
export type Recognised =
  | (Box & { readonly kind: 'rectangle' | 'ellipse' | 'diamond' | 'triangle' })
  | { readonly kind: 'line' | 'arrow'; readonly from: Point; readonly to: Point }

const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
function lengthOf(points: readonly Point[]): number {
  return points.reduce((sum, p, i) => sum + apart(p, points[i - 1] ?? p), 0)
}
/** Points at equal steps along the stroke, so that where the hand was slow does not count for more. */
function evenly(points: readonly Point[], count: number): readonly Point[] {
  const step = lengthOf(points) / (count - 1),
    even: Point[] = []
  let gone = 0
  for (const [i, end] of points.entries()) {
    const start = points[i - 1] ?? end,
      long = apart(start, end)
    while (even.length < count && even.length * step <= gone + long + step * 1e-9) {
      const share = long === 0 ? 0 : (even.length * step - gone) / long
      even.push({ x: start.x + (end.x - start.x) * share, y: start.y + (end.y - start.y) * share })
    }
    gone += long
  }
  return even
}
/** The points where the stroke turns by more than the slack. */
function corners(points: readonly Point[], slack: number): readonly Point[] {
  const first = points[0],
    last = points.at(-1)
  if (first === undefined || last === undefined || points.length < 3) return points
  let far = 0,
    most = 0
  for (const [i, p] of points.entries()) {
    const off = fromLine(p, first, last)
    if (off > most) {
      most = off
      far = i
    }
  }
  if (most <= slack) return [first, last]
  return [...corners(points.slice(0, far + 1), slack), ...corners(points.slice(far), slack).slice(1)]
}

/** A straight stroke, or one that ends in both halves of an arrow head without lifting the pen. */
function lineOrArrow(points: readonly Point[], size: number): Recognised | undefined {
  const turns = corners(points, size * 0.05),
    [from, to, ...head] = turns
  if (from === undefined || to === undefined) return undefined
  if (head.length === 0) return lengthOf(points) <= apart(from, to) * 1.1 ? { kind: 'line', from, to } : undefined
  const shaft = apart(from, to)
  const [one, two] = head.length === 2 ? head : head.length === 3 ? [head[0], head[2]] : []
  if (one === undefined || two === undefined) return undefined
  const back = head.length === 3 ? head[1] : undefined
  if (back !== undefined && apart(back, to) > shaft * 0.12) return undefined
  // How far each half of the head points back along the shaft, and to which side.
  const sides = [one, two].map((end) => {
    const long = apart(end, to),
      cross = (from.x - to.x) * (end.y - to.y) - (from.y - to.y) * (end.x - to.x),
      dot = (from.x - to.x) * (end.x - to.x) + (from.y - to.y) * (end.y - to.y),
      degrees = (Math.atan2(Math.abs(cross), dot) * 180) / Math.PI
    return long >= shaft * 0.06 && long <= shaft * 0.5 && degrees >= 12 && degrees <= 75 ? Math.sign(cross) : 0
  })
  return (sides[0] ?? 0) * (sides[1] ?? 0) < 0 ? { kind: 'arrow', from, to } : undefined
}

function closedShape(points: readonly Point[], box: Box, size: number): Recognised | undefined {
  const { x, y, width, height } = box,
    a = width / 2,
    b = height / 2,
    middle = { x: x + a, y: y + b }
  if (Math.min(width, height) < size * 0.12) return undefined
  const around = (outline: readonly Point[]) => ({
    long: lengthOf([...outline, ...outline.slice(0, 1)]),
    off: (p: Point) => Math.min(...outline.map((q, i) => fromLine(p, q, outline[(i + 1) % outline.length] ?? q))),
  })
  const shapes = {
    rectangle: around([
      { x, y },
      { x: x + width, y },
      { x: x + width, y: y + height },
      { x, y: y + height },
    ]),
    diamond: around([
      { x: middle.x, y },
      { x: x + width, y: middle.y },
      { x: middle.x, y: y + height },
      { x, y: middle.y },
    ]),
    triangle: around([
      { x: middle.x, y },
      { x: x + width, y: y + height },
      { x, y: y + height },
    ]),
    ellipse: around(
      Array.from({ length: 48 }, (_, i) => ({
        x: middle.x + a * Math.cos((i * Math.PI) / 24),
        y: middle.y + b * Math.sin((i * Math.PI) / 24),
      })),
    ),
  }
  const drawn = lengthOf(points)
  const [best, next] = (['rectangle', 'diamond', 'triangle', 'ellipse'] as const)
    .map((kind) => {
      const { long, off } = shapes[kind],
        offs = points.map(off)
      const mean = offs.reduce((sum, n) => sum + n, 0) / offs.length / size
      const isClose = mean <= 0.035 && Math.max(...offs) <= size * 0.12 && drawn >= long * 0.75 && drawn <= long * 1.25
      return { kind, mean, isClose }
    })
    .sort((one, other) => one.mean - other.mean)
  return best?.isClose === true && next !== undefined && next.mean >= best.mean * 1.4
    ? { kind: best.kind, ...box }
    : undefined
}

/**
 * The shape that one stroke was meant to be, or nothing if that is not clear. The same samples give the same answer
 * everywhere, at any size. Closed shapes are upright: a tilted one is not recognised.
 */
export function recognise(samples: readonly Point[]): Recognised | undefined {
  if (samples.length < 2) return undefined
  const xs = samples.map((p) => p.x),
    ys = samples.map((p) => p.y),
    x = Math.min(...xs),
    y = Math.min(...ys)
  const box = { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y },
    size = Math.hypot(box.width, box.height)
  if (!(size > 0)) return undefined
  const points = evenly(samples, 96),
    first = points[0],
    last = points.at(-1)
  if (first === undefined || last === undefined) return undefined
  return apart(first, last) <= size * 0.2 ? closedShape(points, box, size) : lineOrArrow(points, size)
}
