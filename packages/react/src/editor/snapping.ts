import type { Box, Point } from './chosen.ts'

/** A line that shows why a frame stopped where it did. A gap is one of several equal spaces. */
export interface Guide {
  readonly kind: 'line' | 'gap'
  readonly from: Point
  readonly to: Point
}
export interface Snapped extends Point {
  readonly guides: readonly Guide[]
}
export const gridSize = 20
/** This near another edge is on it, in pixels. */
export const snapReach = 7
export type Axis = 'x' | 'y'
interface Pull {
  readonly by: number
  readonly guides: readonly Guide[]
}
const sideOf = (axis: Axis) => (axis === 'x' ? 'width' : 'height')
const other = (axis: Axis): Axis => (axis === 'x' ? 'y' : 'x')
const end = (box: Box, axis: Axis) => box[axis] + box[sideOf(axis)]
const linesOf = (box: Box, axis: Axis) => [box[axis], box[axis] + box[sideOf(axis)] / 2, end(box, axis)]
const point = (axis: Axis, along: number, across: number): Point =>
  axis === 'x' ? { x: along, y: across } : { x: across, y: along }

/** To the edge or middle of another frame that is nearest to one of these places on the moving box. */
function toLines(box: Box, places: readonly number[], others: readonly Box[], axis: Axis, reach: number) {
  let best: { readonly by: number; readonly at: number } | undefined
  for (const near of others)
    for (const at of linesOf(near, axis))
      for (const place of places) {
        const by = at - place
        if (Math.abs(by) <= reach && (best === undefined || Math.abs(by) < Math.abs(best.by))) best = { by, at }
      }
  if (best === undefined) return undefined
  const { by, at } = best,
    across = other(axis),
    all = [box, ...others.filter((near) => linesOf(near, axis).includes(at))]
  const guide: Guide = {
    kind: 'line',
    from: point(axis, at, Math.min(...all.map((near) => near[across]))),
    to: point(axis, at, Math.max(...all.map((near) => end(near, across)))),
  }
  return { by, guides: [guide] }
}
/** To where the space on both sides is the same, or is the space two frames in the same row already have. */
function toGaps(box: Box, others: readonly Box[], axis: Axis, reach: number): Pull | undefined {
  const across = other(axis),
    size = box[sideOf(axis)],
    middle = box[across] + box[sideOf(across)] / 2
  const row = others
    .filter((near) => near[across] < end(box, across) && end(near, across) > box[across])
    .sort((a, b) => a[axis] - b[axis])
  const gap = (from: number, to: number): Guide => ({
    kind: 'gap',
    from: point(axis, from, middle),
    to: point(axis, to, middle),
  })
  let best: Pull | undefined
  const offer = (at: number, guides: readonly Guide[]) => {
    const by = at - box[axis]
    if (Math.abs(by) <= reach && (best === undefined || Math.abs(by) < Math.abs(best.by))) best = { by, guides }
  }
  for (const [i, near] of row.entries()) {
    const next = row[i + 1]
    if (next === undefined) break
    const from = end(near, axis),
      to = next[axis],
      space = to - from,
      left = (space - size) / 2
    if (space <= 0) continue
    if (left > 0) offer(from + left, [gap(from, from + left), gap(to - left, to)])
    offer(end(next, axis) + space, [gap(from, to), gap(end(next, axis), end(next, axis) + space)])
    offer(near[axis] - space - size, [gap(near[axis] - space, near[axis]), gap(from, to)])
  }
  return best
}
const nearer = (a: Pull | undefined, b: Pull | undefined): Pull | undefined =>
  a === undefined ? b : b === undefined || Math.abs(a.by) <= Math.abs(b.by) ? a : b
const toGrid = (at: number): Pull => ({ by: Math.round(at / gridSize) * gridSize - at, guides: [] })

export interface Rules {
  readonly others: readonly Box[]
  /** How near counts as there, in board units. */
  readonly reach: number
  readonly grid: boolean
}
/** How much further a moving box goes to line up with what is around it. */
export function snapMove(box: Box, axes: readonly Axis[], { others, reach, grid }: Rules): Snapped {
  const [x, y] = (['x', 'y'] as const).map((axis) =>
    axes.includes(axis)
      ? (nearer(toLines(box, linesOf(box, axis), others, axis, reach), toGaps(box, others, axis, reach)) ??
        (grid ? toGrid(box[axis]) : undefined))
      : undefined,
  )
  // A gap is drawn through the middle of the box, which the other axis may have moved.
  const drawn = (pull: Pull | undefined, dx: number, dy: number) =>
    (pull?.guides ?? []).map((guide) =>
      guide.kind === 'line'
        ? guide
        : {
            ...guide,
            from: { x: guide.from.x + dx, y: guide.from.y + dy },
            to: { x: guide.to.x + dx, y: guide.to.y + dy },
          },
    )
  const across = x?.by ?? 0,
    down = y?.by ?? 0
  return { x: across, y: down, guides: [...drawn(x, 0, down), ...drawn(y, across, 0)] }
}
/** The same for a corner that is dragged. */
export function snapCorner(corner: Point, { others, reach, grid }: Rules, axes: readonly Axis[] = ['x', 'y']): Snapped {
  const box = { ...corner, width: 0, height: 0 }
  const [x, y] = (['x', 'y'] as const).map((axis) =>
    axes.includes(axis)
      ? (toLines(box, [corner[axis]], others, axis, reach) ?? (grid ? toGrid(corner[axis]) : undefined))
      : undefined,
  )
  return { x: x?.by ?? 0, y: y?.by ?? 0, guides: [...(x?.guides ?? []), ...(y?.guides ?? [])] }
}
