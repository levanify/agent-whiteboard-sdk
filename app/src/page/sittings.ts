import type { Moment } from './server.ts'

export interface Sitting {
  readonly by: string
  readonly byName: string
  readonly isAgent: boolean
  /** Newest first. */
  readonly moments: readonly Moment[]
}
const pause = 30 * 60_000
const isSameDay = (a: string, b: string): boolean => new Date(a).toDateString() === new Date(b).toDateString()

/** Puts together what one person or agent did without a long break on one day. */
export function sittings(moments: readonly Moment[]): readonly Sitting[] {
  const result: { by: string; byName: string; isAgent: boolean; moments: Moment[] }[] = []
  for (const moment of moments) {
    const last = result.at(-1),
      later = last?.moments.at(-1)
    if (
      last !== undefined &&
      later !== undefined &&
      last.by === moment.by &&
      last.byName === moment.byName &&
      isSameDay(later.at, moment.at) &&
      Date.parse(later.at) - Date.parse(moment.at) < pause
    )
      last.moments.push(moment)
    else result.push({ by: moment.by, byName: moment.byName, isAgent: moment.via === 'agent', moments: [moment] })
  }
  return result
}
