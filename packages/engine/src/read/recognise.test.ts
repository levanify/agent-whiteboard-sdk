import { expect, test } from 'vitest'
import { recognise } from '../index.ts'

type Point = readonly [x: number, y: number]
/** A stroke through the corners as a hand draws it: many points, none quite on the line. */
function drawn(corners: readonly Point[], wobble = 2) {
  const samples = corners.slice(1).flatMap(([x, y], i) => {
    const [fromX, fromY] = corners[i] ?? [x, y]
    return Array.from({ length: 24 }, (_, step) => ({
      x: fromX + ((x - fromX) * step) / 24 + Math.sin(step * 1.7 + i) * wobble,
      y: fromY + ((y - fromY) * step) / 24 + Math.cos(step * 2.3 + i) * wobble,
    }))
  })
  const [x, y] = corners.at(-1) ?? [0, 0]
  return [...samples, { x, y }]
}
const round = (width: number, height: number, turns = 1) =>
  Array.from({ length: Math.round(60 * turns) }, (_, i): Point => {
    const angle = 0.4 + (i * 2 * Math.PI) / 58
    return [100 + (width / 2) * Math.cos(angle), 80 + (height / 2) * Math.sin(angle)]
  })
const box: readonly Point[] = [
  [10, 10],
  [210, 14],
  [206, 122],
  [8, 118],
  [14, 6],
]
const rhombus: readonly Point[] = [
  [100, 0],
  [200, 60],
  [102, 121],
  [0, 62],
  [96, 3],
]
const triangle: readonly Point[] = [
  [100, 0],
  [200, 150],
  [0, 150],
  [98, 2],
]
const arrow: readonly Point[] = [
  [0, 0],
  [200, 40],
  [168, 52],
  [198, 41],
  [176, 14],
]

test.each([
  ['rectangle', box],
  ['diamond', rhombus],
  ['triangle', triangle],
  ['ellipse', round(200, 120)],
  ['ellipse', round(120, 120)],
  [
    'line',
    [
      [0, 0],
      [150, 70],
    ],
  ],
  ['arrow', arrow],
  ['arrow', [...arrow.slice(0, 3), [176, 14]]],
] satisfies readonly (readonly [string, readonly Point[]])[])('recognises a %s drawn by hand', (kind, corners) => {
  const samples = drawn(corners, kind === 'ellipse' ? 0.6 : 2)
  expect(recognise(samples)?.kind).toBe(kind)
  expect(recognise(samples.toReversed())?.kind).toBe(kind === 'arrow' ? undefined : kind)
  const small = samples.map(({ x, y }) => ({ x: x / 40 - 9000, y: y / 40 + 500 }))
  expect(recognise(small)?.kind).toBe(kind)
})

test('gives the box of a shape, and both ends of an arrow in the way it was drawn', () => {
  expect(recognise(drawn(box, 0))).toEqual({ kind: 'rectangle', x: 8, y: 6, width: 202, height: 116 })
  const found = recognise(drawn(arrow, 0))
  expect(found).toMatchObject({ kind: 'arrow', from: { x: 0, y: 0 } })
  if (found?.kind !== 'arrow') throw new Error('Not an arrow')
  expect(Math.hypot(found.to.x - 200, found.to.y - 40)).toBeLessThan(4)
})

test.each<readonly [string, readonly Point[]]>([
  [
    'a tick',
    [
      [0, 40],
      [30, 80],
      [110, 0],
    ],
  ],
  [
    'a zigzag',
    [
      [0, 0],
      [40, 60],
      [80, 0],
      [120, 60],
      [160, 0],
    ],
  ],
  [
    'a triangle on its tip',
    [
      [0, 0],
      [200, 0],
      [100, 150],
      [2, 4],
    ],
  ],
  [
    'a tilted box',
    [
      [30, 0],
      [210, 85],
      [180, 145],
      [0, 60],
      [28, 3],
    ],
  ],
  ['two times round', round(200, 120, 2)],
  ['an open arc', round(200, 120, 0.6)],
  [
    'a letter L',
    [
      [0, 0],
      [0, 100],
      [70, 100],
    ],
  ],
  [
    'an arrow with half a head',
    [
      [0, 0],
      [200, 0],
      [170, 20],
    ],
  ],
])('leaves %s as ink', (_name, corners) => {
  expect(recognise(drawn(corners, 1))).toBeUndefined()
})

test('leaves a dot and a single point as ink', () => {
  expect(recognise([{ x: 1, y: 1 }])).toBeUndefined()
  expect(
    recognise([
      { x: 1, y: 1 },
      { x: 1, y: 1 },
    ]),
  ).toBeUndefined()
})
