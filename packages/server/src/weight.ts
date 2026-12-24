import type { BoardReader } from '@agent-whiteboard/engine'

const known = new WeakMap<object, number>()
function weigh(part: object): number {
  const before = known.get(part)
  if (before !== undefined) return before
  const weight = JSON.stringify(part).length
  known.set(part, weight)
  return weight
}
/** About how many letters a board is saved in. Only what is new since the last time is counted again. */
export function weightOf({ frames, edges, margin }: BoardReader): number {
  let sum = 0
  for (const parts of [frames.values(), edges.values(), margin.comments]) for (const part of parts) sum += weigh(part)
  return sum
}
