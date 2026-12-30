import { expect, test } from 'vitest'
import { pointAlong } from '../index.ts'

test('a share of a line is measured along all of its legs', () => {
  const line = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 300 },
  ]
  expect([0, 0.125, 0.25, 0.5, 1].map((share) => pointAlong(line, share))).toEqual([
    { x: 0, y: 0 },
    { x: 50, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 100, y: 300 },
  ])
  expect(pointAlong([], 0.5)).toEqual({ x: 0, y: 0 })
})
