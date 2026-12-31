import { expect, test } from 'vitest'
import { mustBe } from '../kernel/define/must-be.ts'
import { type Connector, connector } from '../model/connector.ts'
import type { FrameId } from '../model/frame.ts'
import { corners, shapeIn, shapeKinds } from '../model/shape.ts'
import type { Placed } from './obstacles.ts'
import { type Drawn, routeEach } from './routes.ts'

const box = (id: string, x: number, y: number, more: object = {}): Placed => ({
  id: `b_${id}` as FrameId,
  parent: null,
  x,
  y,
  width: 160,
  height: 80,
  ...more,
})
const line = (id: string, from: string, to: string, more: object = {}): Connector =>
  mustBe(connector, {
    id: `e_${id}`,
    from: { id: `b_${from}`, side: 'auto' },
    to: { id: `b_${to}`, side: 'auto' },
    label: '',
    ...more,
  })
const pointsOf = (drawn: readonly Drawn[], id: string) => {
  const path = drawn.find(({ edge }) => edge.id === `e_${id}`)?.path
  if (path === undefined || !('points' in path)) throw new Error(`No way for ${id}`)
  return path.points
}
const endOf = (drawn: readonly Drawn[], id: string) => pointsOf(drawn, id).at(-1)
const plan = [box('draft', 0, 0), box('review', 300, 120), box('ship', 300, 300)]

test('two arrows into one side have ends of their own, in the order in which they come', () => {
  const drawn = routeEach([line('1', 'review', 'ship', { label: 'yes' }), line('2', 'draft', 'ship')], plan)
  expect(endOf(drawn, '2')).toEqual({ x: 360, y: 300 })
  expect(endOf(drawn, '1')).toEqual({ x: 400, y: 300 })
  // The arrow from right above stays straight, so it leaves its frame at the same place.
  expect(pointsOf(drawn, '1')).toEqual([
    { x: 400, y: 200 },
    { x: 400, y: 300 },
  ])
})

test('an end that somebody placed stays in the middle, and the others go beside it', () => {
  const placed = line('1', 'review', 'ship', { to: { id: 'b_ship', side: 'top' } }),
    drawn = routeEach([placed, line('2', 'draft', 'ship')], plan)
  expect(endOf(drawn, '1')).toEqual({ x: 380, y: 300 })
  expect(endOf(drawn, '2')).toEqual({ x: 340, y: 300 })
})

test('a line alone on its side is in the middle, and lines without words leave a frame together, like branches', () => {
  const frames = [box('top', 200, 0), box('a', 0, 300), box('b', 200, 300), box('c', 400, 300)]
  const drawn = routeEach([line('1', 'top', 'a'), line('2', 'top', 'b'), line('3', 'top', 'c')], frames)
  expect(['1', '2', '3'].map((id) => pointsOf(drawn, id)[0])).toEqual(Array(3).fill({ x: 280, y: 80 }))
  expect(['1', '2', '3'].map((id) => endOf(drawn, id)?.x)).toEqual([80, 280, 480])
  const said = routeEach([line('1', 'top', 'a', { label: 'no' }), line('3', 'top', 'c', { label: 'yes' })], frames)
  expect(['1', '3'].map((id) => pointsOf(said, id)[0]?.x)).toEqual([260, 300])
})

test('two arrows there and back run beside each other', () => {
  const drawn = routeEach([line('1', 'a', 'b'), line('2', 'b', 'a')], [box('a', 0, 0), box('b', 400, 0)])
  const [there, back] = [pointsOf(drawn, '1'), pointsOf(drawn, '2')]
  expect([there.length, back.length]).toEqual([2, 2])
  expect(there[0]?.y).not.toBe(back[0]?.y)
})

test('an end beside the middle still touches a shape that is not a box, and many keep to their side', () => {
  const decision = box('ship', 300, 300, { style: { preset: 'diamond' } }),
    drawn = routeEach([line('1', 'review', 'ship'), line('2', 'draft', 'ship')], [...plan.slice(0, 2), decision])
  for (const id of ['1', '2']) {
    const { x = 0, y = 0 } = endOf(drawn, id) ?? {}
    expect(Math.abs(x - 380) / 80 + Math.abs(y - 340) / 40).toBeCloseTo(1, 1)
  }
  const many = Array.from({ length: 12 }, (_, i) => box(`n${i}`, -900 + i * 200, 0)),
    all = routeEach(
      many.map((_, i) => line(`${i}`, `n${i}`, 'hub')),
      [...many, box('hub', 200, 900)],
    )
  const places = many.map((_, i) => endOf(all, `${i}`)).filter((at) => at?.y === 900)
  expect(new Set(places.map((at) => at?.x)).size).toBe(places.length)
  expect(places.every((at) => at !== undefined && at.x > 200 && at.x < 360)).toBe(true)
})

test('some lines of a board are drawn as they are among all of them', () => {
  const all = [line('1', 'review', 'ship'), line('2', 'draft', 'ship')]
  expect(routeEach(all.slice(0, 1), plan, all)[0]?.path).toEqual(routeEach(all, plan)[0]?.path)
})

test('a line ends on the outline of any shape, also of one that is turned or flipped', () => {
  const presets = Object.keys(shapeKinds) as (keyof typeof shapeKinds)[],
    looks = [{}, { flipX: true }, { flipY: true }, { degrees: 30 }, { degrees: 90 }, { degrees: 200, flipX: true }]
  const beside: string[] = []
  for (const preset of presets)
    for (const look of looks)
      for (const side of ['left', 'right', 'top', 'bottom'] as const) {
        const style = { preset, ...look },
          shape = box('a', 0, 0, { style }),
          away = { left: [-600, 0], right: [700, 0], top: [0, -500], bottom: [0, 500] }[side] as [number, number],
          one = line('1', 'b', 'a', { to: { id: 'b_a', side } }),
          at = endOf(routeEach([one], [shape, box('b', ...away)]), '1') ?? { x: 0, y: 0 }
        const path = shapeIn(style, 160, 80).silhouette ?? 'M0 0L160 0L160 80L0 80Z',
          turn = (-(look.degrees ?? 0) * Math.PI) / 180,
          [x, y] = [at.x - 80, at.y - 40]
        const [across, down] = [
          x * Math.cos(turn) - y * Math.sin(turn) + 80,
          x * Math.sin(turn) + y * Math.cos(turn) + 40,
        ]
        const far = Math.min(
          ...corners(path).flatMap((part) =>
            part.map(([ax, ay], i) => {
              const [bx, by] = part[(i + 1) % part.length] ?? [ax, ay],
                long = (bx - ax) ** 2 + (by - ay) ** 2 || 1,
                share = Math.max(0, Math.min(1, ((across - ax) * (bx - ax) + (down - ay) * (by - ay)) / long))
              return Math.hypot(ax + share * (bx - ax) - across, ay + share * (by - ay) - down)
            }),
          ),
        )
        // Between the two bars of an equals sign it ends beside them.
        if (far > (preset === 'equalsSign' ? 12 : 0.6))
          beside.push(`${preset} ${JSON.stringify(look)} ${side} ${far.toFixed(1)}`)
      }
  expect(beside).toEqual([])
})

test('the label of an entity line stands away from the counts at its ends', () => {
  const semantic = { kind: 'er', from: 'one', to: 'zeroOrMany' } as const
  const frames = [box('user', 0, 80), box('order', 320, 0), box('bill', 320, 160)],
    drawn = routeEach(
      [
        line('1', 'user', 'order', { label: 'places', semantic }),
        line('2', 'user', 'bill', { label: 'pays', semantic }),
      ],
      frames,
    )
  // Its first and last parts are longer than the one between them, and the counts are there.
  for (const id of ['1', '2'])
    expect(drawn.find(({ edge }) => edge.id === `e_${id}`)).toMatchObject({ path: { label: { x: 240 } } })
})
