import { type Canvas, createCanvas, type Image, loadImage } from '@napi-rs/canvas'
import { Effect, Schema } from 'effect'

/** The drawing library cannot read this picture, or cannot draw at this size. */
export class CannotDraw extends Schema.TaggedError<CannotDraw, { readonly brand: unique symbol }>()('CannotDraw', {
  cause: Schema.Defect(),
}) {}
const cannot = (cause: unknown) => new CannotDraw({ cause })

export const imageOf = (bytes: Uint8Array): Effect.Effect<Image, CannotDraw> =>
  Effect.tryPromise({ try: () => loadImage(Buffer.from(bytes)), catch: cannot })

interface Size {
  readonly width: number
  readonly height: number
}
/** The picture drawn at this size, on what is there or on a colour. */
export const drawnAt = (image: Image, { width, height }: Size, on?: string): Effect.Effect<Canvas, CannotDraw> =>
  Effect.try({
    try: () => {
      const canvas = createCanvas(width, height),
        pen = canvas.getContext('2d')
      if (on !== undefined) {
        pen.fillStyle = on
        pen.fillRect(0, 0, width, height)
      }
      pen.drawImage(image, 0, 0, canvas.width, canvas.height)
      return canvas
    },
    catch: cannot,
  })

/** As a PNG, or as a JPEG of this quality. */
export const encoded = (canvas: Canvas, quality?: number): Effect.Effect<Buffer, CannotDraw> =>
  Effect.tryPromise({
    try: () => (quality === undefined ? canvas.encode('png') : canvas.encode('jpeg', quality)),
    catch: cannot,
  })
