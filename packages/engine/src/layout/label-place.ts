import type { Connector, Point } from '../model/connector.ts'
import { labelRoom } from './line-labels.ts'
import type { Route } from './routes.ts'

/** How much of a line the counts at its ends need. */
const countRoom = 40
/**
 * The middle of the longest part, where the label has most room. Counts at the ends need some of the first and the last.
 * A label that is wider than a level part beside a frame would lie on that frame. It goes to an upright part between two
 * level ones if there is more room, because there it has both of them.
 */
export function middleAlong(
  points: readonly Point[],
  { semantic, label }: Pick<Connector, 'semantic' | 'label'>,
  look: Route['look'],
): Point | undefined {
  const taken = semantic?.kind === 'er' && points.length > 3 ? countRoom : 0
  const parts = points.slice(1).map((to, i) => {
    const from = points[i] ?? to,
      isEnd = i === 0 || i === points.length - 2
    return {
      ...{ isEnd, isLevel: from.y === to.y, middle: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 } },
      length: Math.abs(from.x - to.x) + Math.abs(from.y - to.y) - (isEnd ? taken : 0),
    }
  })
  const most = <Part extends { readonly length: number }>(all: readonly Part[]): Part | undefined =>
    all.reduce<Part | undefined>(
      (best, one) => (best === undefined || one.length > best.length ? one : best),
      undefined,
    )
  const longest = most(parts)
  if (longest === undefined) return points[0]
  if (!longest.isEnd || !longest.isLevel || longest.length >= labelRoom({ x: 0, y: 0, text: label }, look).width)
    return longest.middle
  const between = parts.flatMap(({ isLevel, middle }, i) => {
    const before = parts[i - 1],
      after = parts[i + 1]
    return !isLevel && before?.isLevel && after?.isLevel
      ? [{ middle, length: 2 * Math.min(before.length, after.length) }]
      : []
  })
  const other = most(between)
  return other !== undefined && other.length > longest.length ? other.middle : longest.middle
}
