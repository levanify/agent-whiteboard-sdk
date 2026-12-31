import { expect, test } from 'vitest'
import { canGoRight, canTurn, goneRight, namedBy, turned } from './chart-steps.ts'

test('a column is the names or the numbers, and not both', () => {
  expect(namedBy('c_1', ['c_1', 'c_2'])).toEqual({ labels: 'c_1', values: ['c_2'] })
  // Without another series the chart keeps its own.
  expect(namedBy('c_1', ['c_1'])).toEqual({ labels: 'c_1' })
})
test('series are ticked, from one to eight of them', () => {
  expect([turned('c_2', ['c_1'], false), turned('c_1', ['c_1', 'c_2'], false)]).toEqual([['c_1', 'c_2'], ['c_2']])
  expect(turned('c_2', ['c_1'], true)).toEqual(['c_2'])
  const eight = Array.from({ length: 8 }, (_, index) => `c_${index}`)
  expect([canTurn('c_0', ['c_0']), canTurn('c_9', eight), canTurn('c_1', eight)]).toEqual([false, false, true])
})
test('one series stays on the left axis', () => {
  const shown = ['c_1', 'c_2']
  expect([canGoRight('c_1', shown, []), canGoRight('c_1', shown, ['c_2'])]).toEqual([true, false])
  expect(canGoRight('c_2', shown, ['c_2'])).toBe(true)
  expect([goneRight('c_1', [], true), goneRight('c_1', ['c_1'], false)]).toEqual([['c_1'], null])
})
