import { expect, test } from 'vitest'
import { levelsOf, visualOrder } from './directions.ts'

/** The letters from left to right, as somebody sees them. */
const seen = (text: string): string => {
  const levels = levelsOf(text, false)
  return visualOrder(Array.from(text, (letter, at) => ({ letter, level: levels?.[at] ?? 0 })))
    .map(({ letter }) => letter)
    .join('')
}
test.each([
  // As a browser shows it: what belongs to an amount stays on its side of the number.
  ['שלום – 50% (test)', '50% – םולש (test)'],
  ['שלום $50 עולם', 'םלוע $50 םולש'],
  ['שלום 5 % עולם', 'םלוע % 5 םולש'],
  ['שלום 1,250.50€', '1,250.50€ םולש'],
  ['Up 50% שלום', 'Up 50% םולש'],
  ['50% off', '50% off'],
])('%s', (text, shown) => expect(seen(text)).toBe(shown))
