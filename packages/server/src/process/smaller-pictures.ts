import { type BoardReader, byteLimit, type Frame, isTurned, pictureSize, scene } from '@agent-whiteboard/engine'
import { Effect } from 'effect'
import { drawnAt, encoded, imageOf } from './canvas.ts'

/** A photo of a phone has at most about this many dots. Each of them takes four bytes while it is made smaller. */
const mostDots = 50_000_000
type Bitmap = Extract<NonNullable<Frame['artwork']>, { kind: 'picture' }>

/** Nothing if it is too large, or if the drawing library cannot read it. */
const reduced = Effect.fnUntraced(
  function* (picture: Bitmap, share: number) {
    const { across, down, crop, type, data } = picture
    if (across * down > mostDots) return undefined
    const whole = yield* imageOf(Buffer.from(data, 'base64'))
    // A photo that says it is turned would come out in another shape.
    if (share >= 1 || whole.width !== across || whole.height !== down) return picture
    const width = Math.max(1, Math.round(across * share)),
      height = Math.max(1, Math.round(down * share)),
      isPhoto = type === 'image/jpeg',
      bytes = yield* encoded(yield* drawnAt(whole, { width, height }), isPhoto ? 90 : undefined)
    const [x, y] = [width / across, height / down]
    return {
      ...picture,
      ...(crop && { crop: { x: crop.x * x, y: crop.y * y, width: crop.width * x, height: crop.height * y } }),
      type: isPhoto ? 'image/jpeg' : 'image/png',
      across: width,
      down: height,
      data: bytes.toString('base64') as Bitmap['data'],
    } as Bitmap
  },
  Effect.catchTag('CannotDraw', () => Effect.succeed(undefined)),
)

/** A picture as a board can hold it, of at most so many bytes, or nothing if the drawing library cannot read it. */
export const smallPicture = Effect.fnUntraced(
  function* (bytes: Uint8Array, most: number) {
    const size = pictureSize(bytes),
      limit = Math.min(most, byteLimit)
    if (size !== undefined && bytes.length <= limit && !isTurned(bytes)) return bytes
    // Others are small enough to unpack only if they say so. A drawing says nothing and is drawn at a size of ours.
    if (size === undefined || size.across * size.down > mostDots) return undefined
    const whole = yield* imageOf(bytes),
      quality = size.type === 'image/jpeg' ? 88 : undefined
    for (let scale = Math.min(1, 4_000 / Math.max(whole.width, whole.height)); scale > 0.01; scale *= 0.7) {
      const fits = { width: Math.max(1, whole.width * scale), height: Math.max(1, whole.height * scale) },
        made = yield* encoded(yield* drawnAt(whole, fits), quality)
      if (made.length <= limit) return new Uint8Array(made)
    }
    return undefined
  },
  Effect.catchTag('CannotDraw', () => Effect.succeed(undefined)),
)

/**
 * The same board with pictures that have no more dots than show at this scale. The drawing library leaves pictures
 * out without a word when all of them together are too large.
 */
export const withSmallerPictures = Effect.fnUntraced(function* (
  reader: BoardReader,
  isNear: (paint: NonNullable<ReturnType<typeof scene>[number]['paint']>) => boolean,
  scale: number,
) {
  const frames = new Map(reader.frames)
  let empty = 0
  // One after the other, because each of them takes much memory while it is made smaller.
  for (const { id, artwork, width, paint } of scene(reader)) {
    const frame = frames.get(id)
    if (frame === undefined || artwork?.kind !== 'picture' || paint === null || !isNear(paint)) continue
    const small = yield* reduced(artwork, (width * scale) / (artwork.crop?.width ?? artwork.across))
    if (small === undefined) empty++
    else frames.set(id, { ...frame, artwork: small })
  }
  const { template, title, children, margin, anchorFor, addressOf, edges, background } = reader,
    small: BoardReader = { template, title, children, margin, anchorFor, addressOf, edges, background, frames }
  return { reader: small, empty }
})
