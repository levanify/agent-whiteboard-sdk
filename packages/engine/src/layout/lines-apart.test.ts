import { expect, test } from 'vitest'
import { mustBe } from '../kernel/define/read-as.ts'
import { connector, type Point } from '../model/connector.ts'
import type { FrameId } from '../model/frame.ts'
import type { Placed } from './obstacles.ts'
import { type Drawn, routeEach } from './routes.ts'

const box = (id: string, x: number, y: number, width = 160, height = 80): Placed => ({
  id: `b_${id}` as FrameId,
  parent: null,
  x,
  y,
  width,
  height,
})
const line = (from: string, to: string, more: object = {}) =>
  mustBe(connector, {
    id: `e_${from}${to}`,
    from: { id: `b_${from}`, side: 'auto' },
    to: { id: `b_${to}`, side: 'auto' },
    label: '',
    ...more,
  })
const wayOf = (drawn: readonly Drawn[], id: string): readonly Point[] => {
  const path = drawn.find(({ edge }) => edge.id === `e_${id}`)?.path
  if (path === undefined || !('points' in path)) throw new Error(`No way for ${id}`)
  return path.points
}
const levelOf = (points: readonly Point[]) => points[1]?.y ?? 0
/** How often two ways along the grid cross. */
const crossings = (a: readonly Point[], b: readonly Point[]) =>
  a.slice(1).reduce((sum, to, i) => {
    const from = a[i] ?? to
    const cross = b.slice(1).filter((end, j) => {
      const start = b[j] ?? end
      const isBetween = (at: number, one: number, two: number) => at > Math.min(one, two) && at < Math.max(one, two)
      return (
        (isBetween(start.x, from.x, to.x) && isBetween(from.y, start.y, end.y) && start.x === end.x) ||
        (isBetween(from.x, start.x, end.x) && isBetween(start.y, from.y, to.y) && from.x === to.x)
      )
    })
    return sum + cross.length
  }, 0)

test('two lines between the same rows do not share a stretch, and cross no more than they have to', () => {
  const frames = [box('a', 0, 0), box('b', 200, 0), box('c', 300, 400), box('d', 500, 400)],
    drawn = routeEach([line('a', 'c'), line('b', 'd')], frames)
  const [one, two] = [wayOf(drawn, 'ac'), wayOf(drawn, 'bd')]
  expect(Math.abs(levelOf(one) - levelOf(two))).toBe(10)
  expect(crossings(one, two)).toBe(0)
})

test('lines that leave one place together stay together', () => {
  const frames = [box('a', 300, 0), box('b', 0, 300), box('c', 600, 300)],
    drawn = routeEach([line('a', 'b'), line('a', 'c')], frames)
  expect(wayOf(drawn, 'ab').slice(0, 2)).toEqual(wayOf(drawn, 'ac').slice(0, 2))
})

test('lines give way to one side where a frame is in the way, and keep off the frames at both ends', () => {
  const frames = [box('a', 0, 0), box('b', 200, 0), box('c', 300, 400), box('d', 500, 400), box('x', 400, 222, 10, 16)],
    drawn = routeEach([line('a', 'c'), line('b', 'd')], frames)
  const levels = ['ac', 'bd'].map((id) => levelOf(wayOf(drawn, id)))
  expect(levels).toEqual([250, 240])
  const near = [box('a', 0, 0), box('b', 200, 0), box('c', 300, 280), box('d', 500, 280)],
    tight = routeEach([line('a', 'c'), line('b', 'd')], near)
  for (const id of ['ac', 'bd']) {
    const points = wayOf(tight, id)
    expect(levelOf(points)).toBeGreaterThan(88)
    expect(levelOf(points)).toBeLessThan(272)
  }
})
