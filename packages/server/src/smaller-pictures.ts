import { type BoardReader, byteLimit, type Frame, isTurned, pictureSize, scene } from '@agent-whiteboard/engine'
import { createCanvas, loadImage } from '@napi-rs/canvas'

/** A photo of a phone has at most about this many dots. Each of them takes four bytes while it is made smaller. */
const mostDots = 50_000_000
type Bitmap = Extract<NonNullable<Frame['artwork']>, { kind: 'picture' }>

async function reduced(picture: Bitmap, share: number): Promise<Bitmap | undefined> {
  const { across, down, crop, type, data } = picture
  if (across * down > mostDots) return undefined
  try {
    const whole = await loadImage(Buffer.from(data, 'base64'))
    // A photo that says it is turned would come out in another shape.
    if (share >= 1 || whole.width !== across || whole.height !== down) return picture
    const width = Math.max(1, Math.round(across * share)),
      height = Math.max(1, Math.round(down * share)),
      small = createCanvas(width, height)
    small.getContext('2d').drawImage(whole, 0, 0, width, height)
    const [x, y] = [width / across, height / down],
      isPhoto = type === 'image/jpeg',
      bytes = await (isPhoto ? small.encode('jpeg', 90) : small.encode('png'))
    return {
      ...picture,
      ...(crop && { crop: { x: crop.x * x, y: crop.y * y, width: crop.width * x, height: crop.height * y } }),
      type: isPhoto ? 'image/jpeg' : 'image/png',
      across: width,
      down: height,
      data: bytes.toString('base64') as Bitmap['data'],
    } as Bitmap
  } catch {
    return undefined
  }
}

/** A picture as a board can hold it, of at most so many bytes, or nothing if the drawing library cannot read it. */
export async function smallPicture(bytes: Uint8Array, most: number): Promise<Uint8Array | undefined> {
  const size = pictureSize(bytes),
    limit = Math.min(most, byteLimit)
  if (size !== undefined && bytes.length <= limit && !isTurned(bytes)) return bytes
  // Others are small enough to unpack only if they say so. A drawing says nothing and is drawn at a size of ours.
  if (size === undefined || size.across * size.down > mostDots) return undefined
  try {
    const whole = await loadImage(Buffer.from(bytes)),
      isPhoto = size.type === 'image/jpeg'
    for (let scale = Math.min(1, 4_000 / Math.max(whole.width, whole.height)); scale > 0.01; scale *= 0.7) {
      const small = createCanvas(Math.max(1, whole.width * scale), Math.max(1, whole.height * scale))
      small.getContext('2d').drawImage(whole, 0, 0, small.width, small.height)
      const made = await (isPhoto ? small.encode('jpeg', 88) : small.encode('png'))
      if (made.length <= limit) return new Uint8Array(made)
    }
    return undefined
  } catch {
    return undefined
  }
}

/**
 * The same board with pictures that have no more dots than show at this scale. The drawing library leaves pictures
 * out without a word when all of them together are too large.
 */
export async function withSmallerPictures(
  reader: BoardReader,
  isNear: (paint: NonNullable<ReturnType<typeof scene>[number]['paint']>) => boolean,
  scale: number,
): Promise<{ readonly reader: BoardReader; readonly empty: number }> {
  const frames = new Map(reader.frames)
  let empty = 0
  for (const { id, artwork, width, paint } of scene(reader)) {
    const frame = frames.get(id)
    if (frame === undefined || artwork?.kind !== 'picture' || paint === null || !isNear(paint)) continue
    const small = await reduced(artwork, (width * scale) / (artwork.crop?.width ?? artwork.across))
    if (small === undefined) empty++
    else frames.set(id, { ...frame, artwork: small })
  }
  const { template, title, children, margin, anchorFor, addressOf, edges, background } = reader
  return { reader: { template, title, children, margin, anchorFor, addressOf, edges, background, frames }, empty }
}
