import type { Box, Point } from '../model/connector.ts'
import type { Region } from '../model/viewport.ts'

export const moved = (box: Region, x: number, y: number): Region => ({
  left: box.left + x,
  right: box.right + x,
  top: box.top + y,
  bottom: box.bottom + y,
})
/** Whether one box lies in the other. A unit over the edge still counts. */
export const holds = (outer: Region, inner: Region, over = 1): boolean =>
  inner.left >= outer.left - over &&
  inner.right <= outer.right + over &&
  inner.top >= outer.top - over &&
  inner.bottom <= outer.bottom + over
export const meet = (a: Region, b: Region, least = 0): boolean =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > least &&
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > least
export const areaOf = (box: Region): number => (box.right - box.left) * (box.bottom - box.top)
export function around(boxes: readonly Region[]): Region {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const box of boxes) {
    left = Math.min(left, box.left)
    top = Math.min(top, box.top)
    right = Math.max(right, box.right)
    bottom = Math.max(bottom, box.bottom)
  }
  return { left, top, right, bottom }
}

const ways = ['right', 'down', 'left', 'up'] as const
const mostSteps = 60
/** How far a box has to go, straight in one direction, to stand clear of everything. */
export function wayClear(
  box: Region,
  inTheWay: (at: Region) => readonly Region[],
  gap: number,
  inside?: Region,
): { readonly x: number; readonly y: number } | undefined {
  let best: { readonly x: number; readonly y: number } | undefined
  for (const way of ways) {
    let x = 0,
      y = 0
    for (let step = 0; step < mostSteps; step++) {
      const at = moved(box, x, y)
      if (inside !== undefined && !holds(inside, at)) break
      const met = inTheWay(at)
      if (met.length === 0) {
        if (best === undefined || Math.abs(x) + Math.abs(y) < Math.abs(best.x) + Math.abs(best.y)) best = { x, y }
        break
      }
      const all = around(met)
      if (way === 'right') x += Math.ceil(all.right + gap - at.left)
      else if (way === 'down') y += Math.ceil(all.bottom + gap - at.top)
      else if (way === 'left') x -= Math.ceil(at.right - all.left + gap)
      else y -= Math.ceil(at.bottom - all.top + gap)
    }
  }
  return best
}

/** Whether the straight line between two points runs through a box, and not only along its edge. */
export function goesThrough(a: Point, b: Point, { left, right, top, bottom }: Region, inset = 0): boolean {
  let from = 0,
    to = 1
  for (const [start, long, low, high] of [
    [a.x, b.x - a.x, left + inset, right - inset],
    [a.y, b.y - a.y, top + inset, bottom - inset],
  ] as const) {
    if (long === 0) {
      if (start <= low || start >= high) return false
      continue
    }
    const ends = [(low - start) / long, (high - start) / long]
    from = Math.max(from, Math.min(...ends))
    to = Math.min(to, Math.max(...ends))
  }
  return from < to
}
export const boxOf = ({ x, y, width, height }: Box): Region => ({
  left: x,
  top: y,
  right: x + width,
  bottom: y + height,
})
