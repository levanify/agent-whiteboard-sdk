import { Result } from 'effect'
import { isTurned } from '../drawing/pictures/is-turned.ts'
import { readAs } from '../kernel/define/read-as.ts'
import { Board, type BoardReader, type Frame } from '../model/frame.ts'
import { type Picture, pictureSource, shownPart } from '../model/media.ts'
import { base64, fromBase64 } from '../xml/base64.ts'
import { jpegPixels } from './jpeg-read.ts'
import { jpegOf } from './jpeg-write.ts'
import type { Area } from './part.ts'
import { bmpPixels, canvas, gifPixels, type Pixels, pngPixels, readPng } from './pixels.ts'
import { pngOf } from './png-write.ts'

const notCut = 'A cropped picture became an empty box, because the part of it that is hidden could not be cut off',
  still = 'A moving picture that is cropped stands still'
/** Cutting a photo takes about a second, and nobody changes a picture that is on a board. */
const known = new WeakMap<Picture, Promise<Picture | undefined>>()

/** The same board, whose cropped pictures have only the part that shows. The rest may be private. */
export async function withShownPictures(
  state: BoardReader,
): Promise<{ readonly state: BoardReader; readonly leftOut: readonly string[] }> {
  const leftOut = new Set<string>(),
    frames: Frame[] = []
  let isChanged = false
  for (const item of state.frames.values()) {
    const { artwork, ...rest } = item
    if (artwork?.kind !== 'picture' || artwork.crop === undefined) {
      frames.push(item)
      continue
    }
    isChanged = true
    const making = known.get(artwork) ?? cut(artwork)
    known.set(artwork, making)
    const made = await making
    if (made === undefined) leftOut.add(notCut)
    else if (isMoving(artwork)) leftOut.add(still)
    frames.push(made === undefined ? rest : { ...item, artwork: made })
  }
  if (!isChanged) return { state, leftOut: [] }
  const board = new Board(state.title, frames)
  board.dress(state.theme)
  board.paint(state.background)
  for (const edge of state.edges.values()) board.connect(edge)
  return { state: board, leftOut: [...leftOut] }
}
/** The part of a cropped picture that shows, as a picture file of its own. Nothing if it cannot be cut. */
export async function shownFile(picture: Picture): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const made = await cut(picture)
  return made === undefined ? undefined : new Uint8Array(fromBase64(made.data))
}
/** A GIF that goes on by itself says so near its start, in the words of the program that first had them. */
const isMoving = ({ type, data }: Picture): boolean =>
  type === 'image/gif' && String.fromCharCode(...fromBase64(data.slice(0, 1_200))).includes('NETSCAPE2.0')

async function cut({ crop, data, ...picture }: Picture): Promise<Picture | undefined> {
  const part = shownPart({ ...picture, crop }),
    bytes = fromBase64(data)
  if (part.width === picture.across && part.height === picture.down) return { ...picture, data }
  const pixels = await pixelsOf(picture.type, bytes, part)
  if (pixels === undefined) return undefined
  const isPhoto = picture.type === 'image/jpeg',
    made = readAs(pictureSource, {
      type: isPhoto ? 'image/jpeg' : 'image/png',
      across: part.width,
      down: part.height,
      data: base64(isPhoto ? jpegOf(pixels) : await pngOf(pixels)),
    })
  return Result.isSuccess(made) ? { ...picture, ...made.success } : undefined
}
async function pixelsOf(type: Picture['type'], bytes: Uint8Array, part: Area): Promise<Pixels | undefined> {
  if (type === 'image/jpeg') return isTurned(bytes) ? undefined : jpegPixels(bytes, part)
  const png = type === 'image/png' ? readPng(bytes) : undefined
  const whole =
    type === 'image/gif' ? gifPixels(bytes) : type === 'image/bmp' ? bmpPixels(bytes) : png && (await pngPixels(png))
  if (whole === undefined) return undefined
  const { across, colours, solid } = whole,
    shown = canvas(part.width, part.height)
  for (let y = 0; y < part.height; y++)
    for (let x = 0; x < part.width; x++) {
      const at = (part.y + y) * across + part.x + x
      shown.put(x, y, colours[at * 3] ?? 0, colours[at * 3 + 1] ?? 0, colours[at * 3 + 2] ?? 0, solid[at] ?? 255)
    }
  return shown.done()
}
