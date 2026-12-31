import { expect, test } from 'vitest'
import { mustBe } from '../kernel/define/must-be.ts'
import { connector } from '../model/connector.ts'
import type { FrameId } from '../model/frame.ts'
import type { Placed } from './obstacles.ts'
import { routeEach } from './routes.ts'

const box = (id: string, x: number, y: number, width: number, height: number): Placed => ({
  id: `b_${id}` as FrameId,
  parent: null,
  x,
  y,
  width,
  height,
})
type Side = 'auto' | 'left' | 'right' | 'top' | 'bottom'
function way(frames: readonly Placed[], from: Side = 'auto', to: Side = 'auto') {
  const edge = mustBe(connector, {
    id: 'e_way',
    from: { id: 'b_from', side: from },
    to: { id: 'b_to', side: to },
    label: 'words',
  })
  const [line] = routeEach([edge], frames)
  if (line === undefined || !('points' in line.path)) throw new Error('No line')
  const { points, label } = line.path
  return { points: points.map(({ x, y }) => [x, y]), label: [label.x, label.y] }
}
const from = box('from', 0, 0, 180, 180)

test('an elbow turns halfway, so that its arrow head has room', () => {
  expect(way([from, box('to', 344, 500, 200, 100)], 'bottom', 'top')).toEqual({
    points: [
      [90, 180],
      [90, 340],
      [444, 340],
      [444, 500],
    ],
    label: [267, 340],
  })
  expect(way([from, box('to', 500, 344, 100, 200)], 'right', 'left').points).toEqual([
    [180, 90],
    [340, 90],
    [340, 444],
    [500, 444],
  ])
})

test('a small step aside is halfway too, and not at the arrow head', () => {
  expect(way([from, box('to', -4, 500, 200, 100)], 'bottom', 'top').points).toEqual([
    [90, 180],
    [90, 340],
    [96, 340],
    [96, 500],
  ])
})

test('a line with nothing to turn for goes straight, with its words in the middle', () => {
  expect(way([from, box('to', -10, 500, 200, 100)])).toEqual({
    points: [
      [90, 180],
      [90, 500],
    ],
    label: [90, 340],
  })
})

test('one corner is still better than two', () => {
  expect(way([from, box('to', 344, 500, 200, 100)], 'right', 'top').points).toEqual([
    [180, 90],
    [444, 90],
    [444, 500],
  ])
})

test('with a frame at the halfway point it turns in the room beside that frame', () => {
  const { points } = way([from, box('to', 344, 500, 200, 100), box('between', 200, 300, 150, 80)], 'bottom', 'top')
  expect(points).toEqual([
    [90, 180],
    [90, 264],
    [444, 264],
    [444, 500],
  ])
})
