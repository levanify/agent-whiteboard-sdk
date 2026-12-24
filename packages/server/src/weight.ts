import { type BoardReader, workIn } from '@agent-whiteboard/engine'

const known = new WeakMap<object, number>()
function weigh(part: object): number {
  const before = known.get(part)
  if (before !== undefined) return before
  const weight = JSON.stringify(part).length
  known.set(part, weight)
  return weight
}
export interface Weight {
  /** About how many letters a board is saved in. */
  readonly letters: number
  /** What its formulas take to work out. */
  readonly work: number
}
/** Whoever opens or searches a board works its formulas out. This much takes about a second. */
export const mostWork = 5_000_000
/** Only what is new since the last time is counted again. Beyond the most work, formulas are not even looked at. */
export function weightOf({ frames, edges, margin }: BoardReader): Weight {
  let letters = 0,
    work = 0
  for (const parts of [frames.values(), edges.values(), margin.comments])
    for (const part of parts) letters += weigh(part)
  for (const { matrix } of frames.values()) if (matrix !== undefined && work <= mostWork) work += workIn(matrix)
  return { letters, work }
}
