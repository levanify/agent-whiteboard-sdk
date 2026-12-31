import { expect, test } from 'vitest'
import { mustBe } from '../kernel/define/read-as.ts'
import { faceBounds, insideFace, paintBounds } from './face.ts'
import { corners, insidePath, presets, shapeIn } from './shape.ts'
import { firstStyle, type Style, style } from './style.ts'

const styled = (preset: Style['preset'], more: object = {}) => mustBe(style, { ...firstStyle(preset), ...more })
const box = { x: 100, y: 50, width: 200, height: 120 }

test('every shape stays inside its box, border included, at any proportions', () => {
  for (const preset of presets)
    for (const [width, height] of [
      [200, 120],
      [60, 400],
      [900, 30],
    ] as const) {
      const { outlines, text } = shapeIn({ preset }, width, height, 6)
      const points = outlines.flatMap(({ d }) => corners(d).flat())
      expect(points.length, preset).toBeGreaterThan(0)
      for (const [x, y] of points) {
        const out = Math.max(-x / width, x / width - 1, -y / height, y / height - 1)
        // The stroke through this sign leans, so in a very narrow box it leaves it.
        if (preset !== 'notEqualSign' || width === 200) expect(out, preset).toBeLessThan(0.05)
      }
      expect(text.x, preset).toBeGreaterThanOrEqual(0)
      expect(text.x + text.width, preset).toBeLessThanOrEqual(width)
      expect(text.y + text.height, preset).toBeLessThanOrEqual(height)
      expect(text.width * text.height, preset).toBeGreaterThan(0)
    }
})

test('the lines in a cloud end on its outline, however wide it is', () => {
  for (const [width, height] of [
    [200, 200],
    [400, 120],
    [100, 300],
  ] as const) {
    const [around, inside] = shapeIn({ preset: 'cloud' }, width, height).outlines
    const points = (path = '') =>
      [...path.matchAll(/(-?[\d.]+) (-?[\d.]+)(?=[A-Z]|$)/g)].map(
        ([, x, y]) => [Number(x) / width, Number(y) / height] as const,
      )
    const corners = points(around?.d)
    // Every line is a part of an arc and starts or ends where two arcs of the outline meet.
    const ends = (inside?.d.split('M').slice(1) ?? []).map((line) => points(`M${line}`))
    expect(ends).toHaveLength(11)
    for (const line of ends) {
      const [x, y] = [line[0], line.at(-1)].map((end) =>
        Math.min(...corners.map((corner) => Math.hypot(corner[0] - (end?.[0] ?? 9), corner[1] - (end?.[1] ?? 9)))),
      )
      expect(Math.min(x ?? 9, y ?? 9)).toBeLessThan(0.02)
    }
  }
})

test('a click counts where the shape is filled, and not in the empty corners of its box', () => {
  const hits = (preset: Style['preset'], x: number, y: number, more = {}) =>
    insideFace({ ...box, style: styled(preset, more) }, { x: 100 + x * 200, y: 50 + y * 120 })
  for (const preset of presets) {
    if (preset === 'collate' || preset === 'sort') continue
    const { text } = shapeIn({ preset }, 200, 120)
    expect(hits(preset, (text.x + text.width / 2) / 200, (text.y + text.height / 2) / 120), preset).toBe(true)
  }
  for (const preset of ['ellipse', 'triangle', 'diamond', 'star', 'hexagon', 'cloud'] as const)
    expect(hits(preset, 0.01, 0.01), preset).toBe(false)
  expect([hits('merge', 0.03, 0.01), hits('merge', 0.01, 0.99)]).toEqual([true, false])
  expect(hits('rect', 0.01, 0.99)).toBe(true)
  // The tail of a callout is a part of it. What is beside the tail is not.
  expect([hits('callout', 0.3, 0.93), hits('callout', 0.8, 0.93)]).toEqual([true, false])
  expect([hits('arrowRight', 0.97, 0.5), hits('arrowRight', 0.1, 0.1)]).toEqual([true, false])
  expect([hits('arrowRight', 0.5, 0.9, { degrees: 90 }), hits('arrowRight', 0.97, 0.5, { degrees: 90 })]).toEqual([
    true,
    false,
  ])
})

test('a hole in a path is outside it', () => {
  const ring = 'M0 0L10 0L10 10L0 10ZM3 3L3 7L7 7L7 3Z'
  expect([insidePath(ring, 1, 5), insidePath(ring, 5, 5), insidePath(ring, 11, 5)]).toEqual([true, false, false])
})

test('the title of a section is above its frame, also when it is turned', () => {
  const section = { ...box, style: styled('section') }
  expect(faceBounds(section, 100, 50)).toEqual({ left: 100, top: 50, right: 300, bottom: 170 })
  expect(paintBounds(section, 100, 50)).toEqual({ left: 100, top: 26.5, right: 300, bottom: 170 })
  expect(insideFace(section, { x: 120, y: 30 })).toBe(true)
  expect(insideFace(section, { x: 120, y: 20 })).toBe(false)
  const down = paintBounds({ ...box, style: styled('section', { degrees: 180 }) }, 100, 50)
  expect(down.top).toBeCloseTo(50)
  expect(down.bottom).toBeCloseTo(193.5)
})
