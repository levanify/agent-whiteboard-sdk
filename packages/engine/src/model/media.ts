import { z } from 'zod'
import { base64, fromBase64 } from '../drawing/charts/base64.ts'
import { pictureSize } from '../drawing/pictures/picture-size.ts'
import { lastingNumber, lastingText, record } from '../kernel/define/ids.ts'

export const byteLimit = 2 * 1024 * 1024
const dots = lastingNumber('PicturePixels').refine((n) => Number.isSafeInteger(n) && n > 0)
const bitmap = record({
  kind: z.literal('picture'),
  type: z.enum(['image/png', 'image/jpeg', 'image/bmp', 'image/gif']),
  across: dots,
  down: dots,
  data: lastingText('BoardPicture').refine((value) => value.length <= 4 * Math.ceil(byteLimit / 3)),
})
const coordinate = lastingNumber('StrokeOffset').refine((n) => n >= 0)
const pressure = lastingNumber('Pressure').refine((n) => n > 0 && n <= 1)
const thickness = lastingNumber('BrushWidth').refine((n) => n > 0 && n <= 1000)
const sample = record({ x: coordinate, y: coordinate, pressure })
const ink = record({
  kind: z.literal('ink'),
  colour: lastingText('BrushColour', 7, /^#[0-9a-fA-F]{6}$/),
  width: thickness,
  samples: z.array(sample).min(2).max(4096).readonly(),
})
export const artwork = z.discriminatedUnion('kind', [bitmap, ink])
export type Artwork = z.output<typeof artwork>
export type Sample = z.input<typeof sample>
export function fits(content: Artwork | undefined, width: number, height: number) {
  if (content === undefined) return true
  if (content.kind === 'picture') {
    const bytes = fromBase64(content.data)
    if (bytes.length > byteLimit || base64(bytes) !== content.data) return false
    const size = pictureSize(bytes)
    return (
      size !== undefined &&
      size.type === content.type &&
      size.across === content.across &&
      size.down === content.down &&
      size.across * size.down <= 200_000_000 &&
      height === (width * size.down) / size.across
    )
  }
  const half = content.width / 2,
    first = content.samples[0]
  return (
    content.samples.every((p) => p.x >= half && p.y >= half && p.x + half <= width && p.y + half <= height) &&
    content.samples.some((p) => p.x !== first?.x || p.y !== first.y)
  )
}

export function simplify(samples: readonly Sample[]) {
  const points: Sample[] = []
  for (const c of samples) {
    const a = points.at(-2),
      b = points.at(-1)
    if (a !== undefined && b !== undefined && a.pressure === b.pressure && b.pressure === c.pressure) {
      const x = b.x - a.x,
        y = b.y - a.y,
        dx = c.x - b.x,
        dy = c.y - b.y
      if (x * dy === y * dx && x * dx + y * dy >= 0) points.pop()
    }
    points.push(c)
  }
  return points
}
