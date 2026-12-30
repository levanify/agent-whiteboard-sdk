import { type BoardReader, refuse, workIn } from '@agent-whiteboard/engine'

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
/** Letters in a saved board. A board far above this could not be saved any more, and few would fit in memory. */
export const mostWeight = 200_000_000
/** Whether a board may weigh this much. One that is too heavy already can still become lighter. */
export function tooHeavy({ letters, work }: Weight, most: number, before: Weight = { letters: 0, work: 0 }) {
  if (letters > most && letters > before.letters)
    return refuse('too_large', 'A board holds at most 200 MB. Take large pictures off it, or use another board')
  return work > mostWork && work > before.work
    ? refuse(
        'too_large',
        'The formulas on this board are too much work. Give them smaller ranges, or use another board',
      )
    : undefined
}
