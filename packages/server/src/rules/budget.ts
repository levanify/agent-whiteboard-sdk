/** What one person can say on a board: so much at once, and so much a second. A place costs 1. */
const budget = { most: 60, aSecond: 30 }
export const costs = { place: 1, reaction: 6, gather: 30 }

/** What was left at that moment. Nothing is written down for somebody who has not said anything lately. */
export interface Budget {
  readonly left: number
  readonly at: number
}
const leftAt = (now: number, before: Budget | undefined): number =>
  before === undefined ? budget.most : Math.min(budget.most, before.left + ((now - before.at) / 1000) * budget.aSecond)
/** What is left afterwards, or nothing if this is too much at once. */
export function spent(before: Budget | undefined, cost: number, now: number): Budget | undefined {
  const left = leftAt(now, before)
  return left < cost ? undefined : { left: left - cost, at: now }
}
export const isWhole = (before: Budget, now: number): boolean => leftAt(now, before) === budget.most
