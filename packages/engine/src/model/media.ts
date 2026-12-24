import { z } from 'zod'
import { base64, fromBase64 } from '../drawing/charts/base64.ts'
import { pictureSize } from '../drawing/pictures/picture-size.ts'
import { lastingNumber, lastingText, record } from '../kernel/define/ids.ts'
import { altText } from './about.ts'
import { linkAddress } from './link.ts'

export const byteLimit = 2 * 1024 * 1024
const dots = lastingNumber('PicturePixels').refine((n) => Number.isSafeInteger(n) && n > 0)
const colour = lastingText('BrushColour', 7, /^#[0-9a-fA-F]{6}$/)
const source = {
  type: z.enum(['image/png', 'image/jpeg', 'image/bmp', 'image/gif']),
  across: dots,
  down: dots,
  data: lastingText('BoardPicture').refine((value) => value.length <= 4 * Math.ceil(byteLimit / 3)),
}
const fromEdge = lastingNumber('CropStart').refine((n) => Number.isSafeInteger(n) && n >= 0)
/** How a picture is shown. The picture itself stays whole. */
export const pictureLook = {
  crop: record({ x: fromEdge, y: fromEdge, width: dots, height: dots })
    .optional()
    .describe('The part that shows, in dots of the original picture'),
  corner: lastingNumber('PictureCorner')
    .refine((n) => n > 0 && n <= 100_000)
    .optional()
    .describe('The radius of its corners, in board units'),
  border: record({ colour, width: lastingNumber('PictureBorder').refine((n) => n > 0 && n <= 1000) }).optional(),
  alt: altText.optional().describe('What it shows, for people who cannot see it'),
}
export const pictureSource = record(source)
const bitmap = record({ kind: z.literal('picture'), ...source, ...pictureLook })
export type Picture = z.output<typeof bitmap>
const coordinate = lastingNumber('StrokeOffset').refine((n) => n >= 0)
const pressure = lastingNumber('Pressure').refine((n) => n > 0 && n <= 1)
const thickness = lastingNumber('BrushWidth').refine((n) => n > 0 && n <= 1000)
const sample = record({ x: coordinate, y: coordinate, pressure })
const ink = record({
  kind: z.literal('ink'),
  colour,
  width: thickness,
  highlighter: z.literal(true).optional(),
  smooth: z.literal(true).optional(),
  samples: z.array(sample).min(2).max(4096).readonly(),
})
const link = record({ kind: z.literal('link'), address: linkAddress })
export const artwork = z.discriminatedUnion('kind', [bitmap, ink, link])
export type Artwork = z.output<typeof artwork>
export type Sample = z.input<typeof sample>
interface Dots {
  readonly across: number
  readonly down: number
  readonly crop?:
    | { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
    | undefined
}
/** The part of the picture that shows, in its own dots. */
export const shownPart = ({ crop, across, down }: Dots) => crop ?? { x: 0, y: 0, width: across, height: down }
export function pictureHeight(picture: Dots, width: number): number {
  const part = shownPart(picture)
  return (width * part.height) / part.width
}
/** Tells one picture from another, so that a change need not carry the one it replaces. */
export function fingerprint(data: string): string {
  let hash = 2_166_136_261
  for (let i = 0; i < data.length; i++) hash = Math.imul(hash ^ data.charCodeAt(i), 16_777_619)
  return `${data.length}-${(hash >>> 0).toString(16)}`
}
export function fits(content: Artwork | undefined, width: number, height: number) {
  if (content === undefined || content.kind === 'link') return true
  if (content.kind === 'picture') {
    const bytes = fromBase64(content.data)
    if (bytes.length > byteLimit || base64(bytes) !== content.data) return false
    const size = pictureSize(bytes),
      part = shownPart(content)
    return (
      size !== undefined &&
      size.type === content.type &&
      size.across === content.across &&
      size.down === content.down &&
      size.across * size.down <= 200_000_000 &&
      part.x + part.width <= size.across &&
      part.y + part.height <= size.down &&
      height === pictureHeight(content, width)
    )
  }
  const half = content.width / 2,
    first = content.samples[0]
  return (
    content.samples.every((p) => p.x >= half && p.y >= half && p.x + half <= width && p.y + half <= height) &&
    content.samples.some((p) => p.x !== first?.x || p.y !== first.y)
  )
}

/** A stroke at another width. The first and last point still touch its bounds, whatever the rounding. */
export function scaledInk(ink: Extract<Artwork, { kind: 'ink' }>, width: number, height: number, wanted: number) {
  const by = wanted / width,
    half = (ink.width * by) / 2
  const samples = ink.samples.map((point) => ({
    ...point,
    x: Math.max(half, point.x * by),
    y: Math.max(half, point.y * by),
  }))
  return {
    width: Math.max(wanted, ...samples.map((point) => point.x + half)),
    height: Math.max(height * by, ...samples.map((point) => point.y + half)),
    artwork: { ...ink, width: half * 2, samples },
  }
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
