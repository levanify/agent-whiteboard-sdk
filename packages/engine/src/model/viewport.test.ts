import { expect, test } from 'vitest'
import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw new Error(result.message)
  return result
}

const far = 1_000_000_000_000
const initial = { center: { x: far, y: -far }, width: 800, height: 600, zoom: 2 }

test('keeps distant geometry fixed through anchored zoom and pan', async () => {
  const { viewport } = await import('../index.ts')
  const view = value(viewport(initial))
  const here = { space: 'world', x: far + 25.25, y: -far - 50.5 } satisfies import('../index.ts').WorldPoint
  const anchor = value(view.project(here))
  expect(anchor).toEqual({ space: 'pixel', x: 450.5, y: 199 })
  expect(value(view.unproject(anchor))).toEqual(here)
  const closer = value(view.zoomAt(anchor, 3.5))
  const after = value(closer.unproject(anchor))
  expect(after.x).toBeCloseTo(here.x, 3)
  expect(after.y).toBeCloseTo(here.y, 3)
  const moved = value(view.pan({ space: 'pixel', x: 4 * far, y: -4 * far }))
  expect(value(moved.project({ ...here, x: -far, y: far }))).toEqual({ space: 'pixel', x: 400, y: 300 })
  expect(value(view.project(here))).toEqual(anchor)
})

test('refuses nonfinite and degenerate camera operations', async () => {
  const { viewport } = await import('../index.ts')
  const view = value(viewport(initial))
  for (const zoom of [NaN, Infinity, -1, 0, Number.MIN_VALUE, Number.MAX_VALUE]) {
    expect(viewport({ ...initial, zoom })).toMatchObject({ refused: 'invalid' })
  }
  expect(viewport({ ...initial, center: { x: NaN, y: 0 } })).toMatchObject({ refused: 'invalid' })
  expect(view.pan({ space: 'pixel', x: Infinity, y: 0 })).toMatchObject({ refused: 'invalid' })
  expect(view.project({ space: 'world', x: Number.MAX_VALUE, y: 0 })).toMatchObject({ refused: 'invalid' })
  expect(view.zoomAt({ space: 'pixel', x: 0, y: 0 }, 0)).toMatchObject({ refused: 'invalid' })
})

test('returns only intersecting world bounds in paint order across distant tiles', async () => {
  const { viewport, spatialIndex } = await import('../index.ts')
  const objects = Array.from({ length: 4096 }, (_, i) => ({
    id: 'b_' + i,
    x: (i % 2 === 1 ? far : -far) + (i % 64) * 20,
    y: -far + Math.floor(i / 64) * 20,
    width: 20,
    height: 10,
  }))
  const index = value(spatialIndex(objects))
  for (const x of [far, -far, 0]) {
    const view = value(viewport({ ...initial, center: { x: x + 200, y: -far + 150 } }))
    const expected = objects.filter((o) => o.x <= x + 400 && o.x + 20 >= x && o.y <= -far + 300 && o.y + 10 >= -far)
    expect(index.visible(view)).toEqual(expected)
  }
  expect(spatialIndex([...objects, ...objects])).toMatchObject({ refused: 'invalid' })
})

test('rejects pixel data that would silently coerce to a number', async () => {
  const { viewport } = await import('../index.ts')
  const view = value(viewport(initial))
  const bad: import('../index.ts').PixelPoint = { space: 'pixel', x: 20, y: 0 }
  Object.defineProperty(bad, 'x', { value: '20' })
  expect(view.pan(bad)).toMatchObject({ refused: 'invalid' })
  expect(view.unproject(bad)).toMatchObject({ refused: 'invalid' })
  expect(view.zoomAt(bad, 2)).toMatchObject({ refused: 'invalid' })
})

test('a view is found again at the place that it names, and no other place is a view', async () => {
  const { viewport, viewportAt } = await import('../index.ts')
  const view = value(viewport(initial)),
    { place } = view.request
  expect(viewportAt(place)).toMatchObject({ camera: view.camera, region: view.region })
  expect(viewportAt('b_1')).toBeUndefined()
  expect(viewportAt(undefined)).toBeUndefined()
  for (const wrong of ['{', '{"zoom":1}', JSON.stringify({ ...initial, zoom: 0 }), ' '.repeat(3000)])
    expect(viewportAt(`board.viewport:${wrong}`)).toMatchObject({ refused: 'invalid' })
})
