import { isRefusal, type Refusal } from '../kernel/define/refusal.ts'
import { expect, test } from 'vitest'
import { viewport, type PixelPoint } from '../index.ts'

function value<T>(result: T | Refusal): T {
  if (isRefusal(result)) throw Error(result.message)
  return result
}
const center = { x: 0, y: 0 }
const middle = { space: 'pixel', x: 0.5, y: 0.5 } satisfies PixelPoint
const tiny = 2 ** -1024

test('zooms to and from a one-pixel Board at a finite scale with an overflowing reciprocal', () => {
  const camera = { width: 1, height: 1, center, zoom: 5e-309 }
  const original = value(viewport(camera))
  const closer = original.zoomAt(middle, 1)
  expect(closer).toMatchObject({
    camera: { ...camera, zoom: 1 },
    region: { left: -0.5, right: 0.5, top: -0.5, bottom: 0.5 },
  })
  const back = value(value(closer).zoomAt(middle, camera.zoom))
  expect(back.camera).toEqual(camera)
  expect(back.region).toEqual(original.region)
  expect(back.unproject(middle)).toEqual({ space: 'world', ...center })
  expect(original.camera).toEqual(camera)
})

test('keeps an off-center world anchor across two tiny Board scales and repeat zoom', () => {
  const camera = { width: 0.5, height: 0.5, center, zoom: tiny }
  const original = value(viewport(camera))
  const anchor = { space: 'pixel', x: 0.375, y: 0.125 } satisfies PixelPoint
  const distance = 2 ** 1021
  const target = { space: 'world', x: distance, y: -distance }
  expect(original.unproject(anchor)).toEqual(target)
  const wide = original.zoomAt(anchor, tiny / 2)
  expect(wide).toMatchObject({ camera: { ...camera, zoom: tiny / 2, center: { x: -distance, y: distance } } })
  const repeated = value(value(wide).zoomAt(anchor, tiny / 2))
  expect(repeated.unproject(anchor)).toEqual(target)
  const back = value(repeated.zoomAt(anchor, tiny))
  expect(back.unproject(anchor)).toEqual(target)
  expect(back.camera).toEqual(camera)
  expect(back.region).toEqual(original.region)
})

test('refuses an overflowing or collapsed Board region without disturbing the valid tiny view', () => {
  const camera = { width: 1, height: 1, center, zoom: tiny }
  const original = value(viewport(camera))
  expect(original.zoomAt(middle, Number.MIN_VALUE)).toHaveProperty('refused', 'invalid')
  expect(original.zoomAt({ ...middle, x: 0.75 }, 1)).toHaveProperty('refused', 'invalid')
  expect(original.zoomAt({ ...middle, y: Infinity }, tiny)).toHaveProperty('refused', 'invalid')
  expect(original.camera).toEqual(camera)
  expect(original.unproject(middle)).toEqual({ space: 'world', ...center })
})
