import { expect, test } from 'vitest'
import { walked } from './walk-bar.ts'

test('the arrow keys go round, and Home and End go to the ends', () => {
  expect(walked('ArrowRight', 2, 3)).toBe(0)
  expect(walked('ArrowLeft', 0, 3)).toBe(2)
  expect(walked('Home', 1, 3)).toBe(0)
  expect(walked('End', 1, 3)).toBe(2)
  expect(walked('ArrowDown', 1, 3)).toBeUndefined()
  expect(walked('Home', -1, 0)).toBeUndefined()
})
