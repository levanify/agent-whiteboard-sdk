import { expect, test } from 'vitest'
import { viewport } from '../index.ts'
import { isRefusal } from '../kernel/define/refusal.ts'

test('preserves finite pixel and world results across opposite extreme origins', () => {
  const camera = viewport({ center: { x: 1e308, y: -1e308 }, width: 10, height: 10, zoom: 1e-307 })
  if (isRefusal(camera)) throw new Error(camera.message)
  const world = { space: 'world', x: -1e308, y: 1e308 } satisfies import('../index.ts').WorldPoint
  const pixel = { space: 'pixel', x: -15, y: 25 } satisfies import('../index.ts').PixelPoint
  expect(camera.project(world)).toEqual(pixel)
  expect(camera.unproject(pixel)).toEqual(world)
  expect(camera.pan({ space: 'pixel', x: 20, y: -20 })).toMatchObject({ camera: { center: { x: -1e308, y: 1e308 } } })
})
