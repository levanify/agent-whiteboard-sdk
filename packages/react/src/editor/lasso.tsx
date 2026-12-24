import { isRefusal, type Viewport } from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'
import type { Area, Box, Point } from './chosen.ts'

type Side = readonly [Point, Point]
const cornersOf = ({ x, y, width, height }: Box): readonly Point[] => [
  { x, y },
  { x: x + width, y },
  { x: x + width, y: y + height },
  { x, y: y + height },
]
const sidesOf = (points: readonly Point[]): readonly Side[] =>
  points.map((point, i) => [point, points[(i + 1) % points.length] ?? point])
/** On which side of a line a point is: above 0, below 0, or 0 on it. */
const turn = ([a, b]: Side, { x, y }: Point): number => (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)
const cross = (one: Side, other: Side): boolean =>
  turn(one, other[0]) > 0 !== turn(one, other[1]) > 0 && turn(other, one[0]) > 0 !== turn(other, one[1]) > 0

/** What is inside a loop drawn by hand, which closes by itself. Where it crosses itself, all of it counts as inside. */
export function loopArea(points: readonly Point[]): Area {
  const sides = sidesOf(points),
    xs = points.map((point) => point.x),
    ys = points.map((point) => point.y)
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const has = (point: Point): boolean => {
    let turns = 0
    for (const side of sides) {
      const isDown = side[0].y <= point.y
      if (isDown === side[1].y <= point.y) continue
      if (isDown === turn(side, point) > 0) turns += isDown ? 1 : -1
    }
    return turns !== 0
  }
  const crosses = (others: readonly Side[]) => others.some((other) => sides.some((side) => cross(side, other)))
  return {
    holds: (box) => cornersOf(box).every(has) && !crosses(sidesOf(cornersOf(box))),
    meets: (box) => {
      const { x, y, width, height } = box
      if (x > right || x + width < left || y > bottom || y + height < top) return false
      return (
        cornersOf(box).some(has) ||
        points.some((point) => point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height) ||
        crosses(sidesOf(cornersOf(box)))
      )
    },
    passes: (line) => line.some(has) || crosses(line.slice(1).map((point, i): Side => [line[i] ?? point, point])),
  }
}

interface Input {
  readonly points: readonly Point[] | undefined
  readonly viewport: Viewport
}
/** The loop while it is drawn. */
export function Loop({ points, viewport }: Input): ReactNode {
  if (points === undefined) return null
  const path = points.flatMap(({ x, y }) => {
    const at = viewport.project({ space: 'world', x, y })
    return isRefusal(at) ? [] : [`${at.x} ${at.y}`]
  })
  return (
    <svg className="ao-board-guides" aria-hidden="true">
      <path className="ao-board-loop" d={`M${path.join('L')}Z`} />
    </svg>
  )
}
