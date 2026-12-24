import type { Box, Point } from '../model/connector.ts'
import { widthOf } from './measure.ts'
import type { Route } from './routes.ts'

export interface LineLabel extends Point {
  /** Its own ID. The first label of a line has none. */
  readonly which: string | undefined
  readonly text: string
}
/** Whether two boxes share more than an edge. */
export const overlap = (a: Box, b: Box): boolean =>
  Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0.01 &&
  Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0.01
/** The labels of a line that say something, the first one first. */
export const labelsOf = ({ label, more }: Pick<Route, 'label' | 'more'>): readonly LineLabel[] =>
  [{ ...label, which: undefined }, ...more].filter(({ text }) => text.trim() !== '')
/** About the room a label takes. */
export function labelRoom({ x, y, text }: Omit<LineLabel, 'which'>, { labelSize }: Route['look']): Box {
  const lines = text.split('\n'),
    width = Math.max(...lines.map((line) => line.length)) * labelSize * 0.6 + 8,
    height = lines.length * labelSize * 1.25 + 4
  return { x: x - width / 2, y: y - height / 2, width, height }
}

/** The box behind a label that has a fill of its own. */
export function labelGround({ x, y, text }: Omit<LineLabel, 'which'>, { labelSize }: Route['look']): Box {
  const lines = text.split('\n'),
    width = Math.max(...lines.map((line) => widthOf(line, labelSize))) + labelSize * 0.8,
    height = lines.length * labelSize * 1.25 + labelSize * 0.3
  return { x: x - width / 2, y: y - height / 2, width, height }
}

type Said = Omit<LineLabel, 'which'>
const total = (numbers: readonly number[]): number => numbers.reduce((sum, one) => sum + one, 0)
/** These labels below each other, around the place where they were. */
function stacked<Label extends Said>(labels: readonly Label[], look: Route['look']): readonly Label[] {
  const sorted = labels.toSorted((a, b) => a.y - b.y),
    heights = sorted.map((label) => labelRoom(label, look).height)
  let top = total(sorted.map(({ y }) => y)) / sorted.length - total(heights) / 2
  return sorted.map((label, at) => {
    const height = heights[at] ?? 0
    top += height
    return { ...label, y: top - height / 2 }
  })
}
/** The labels of a line, where those that would lie on each other are below each other instead. */
export function standingApart<Label extends Said>(labels: readonly Label[], look: Route['look']): readonly Label[] {
  let groups: readonly (readonly Label[])[] = labels.map((label) => [label])
  for (;;) {
    const rooms = groups.map((group) => stacked(group, look).map((label) => labelRoom(label, look))),
      onEachOther = (one: number, other: number): boolean =>
        rooms[one]?.some((a) => rooms[other]?.some((b) => overlap(a, b))) === true
    const at = groups.findIndex((_, one) => groups.some((_, other) => other > one && onEachOther(one, other)))
    if (at < 0) return groups.flatMap((group) => (group.length === 1 ? group : stacked(group, look)))
    const other = groups.findIndex((_, index) => index > at && onEachOther(at, index))
    groups = groups.with(at, [...(groups[at] ?? []), ...(groups[other] ?? [])]).toSpliced(other, 1)
  }
}
