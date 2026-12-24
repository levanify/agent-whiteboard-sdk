import { byteLimit, isTurned, pictureSize } from '@agent-whiteboard/engine'
import { phrase } from '../language/phrase.ts'

/** What a person may choose. A board stores the first four. A browser turns the others into one of them. */
export const pictureKinds = 'image/png,image/jpeg,image/gif,image/bmp,image/svg+xml,image/webp,image/avif'
const longestSide = 4_000,
  sideOfDrawing = 1_600,
  mostDots = 200_000_000,
  mostRead = 40 * 1024 * 1024

export interface BoardPicture {
  readonly bytes: Uint8Array<ArrayBuffer>
  readonly across: number
  readonly down: number
}
const known = (bytes: Uint8Array<ArrayBuffer>, most: number): BoardPicture | undefined => {
  const size = pictureSize(bytes)
  return size === undefined || bytes.length > most || size.across * size.down > mostDots || isTurned(bytes)
    ? undefined
    : { bytes, across: size.across, down: size.down }
}
const addressOf = (file: Blob): Promise<string> =>
  new Promise((done, fail) => {
    const reader = new FileReader()
    reader.onload = () => done(String(reader.result))
    reader.onerror = () => fail(new Error(phrase('This file could not be read')))
    reader.readAsDataURL(file)
  })

/**
 * A picture that a board can hold, or nothing if this browser cannot show the file. A photo that asks to be turned is
 * drawn upright, as a board shows and crops the dots as they are in the file.
 * An SVG file is drawn as dots, because it may carry scripts. A browser runs none of them for an img element.
 */
export async function boardPicture(file: Blob, most = byteLimit): Promise<BoardPicture | undefined> {
  if (file.size > mostRead) return undefined
  const asIs = known(new Uint8Array(await file.arrayBuffer()), most)
  if (asIs !== undefined) return asIs
  const image = new Image()
  image.src = await addressOf(file)
  try {
    await image.decode()
  } catch {
    return undefined
  }
  const isDrawing = file.type === 'image/svg+xml',
    across = image.naturalWidth || 400,
    down = image.naturalHeight || 300,
    longest = Math.max(across, down)
  let scale = isDrawing ? sideOfDrawing / longest : Math.min(1, longestSide / longest)
  for (; scale * longest >= 16; scale *= 0.7) {
    const canvas = new OffscreenCanvas(Math.max(1, across * scale), Math.max(1, down * scale)),
      context = canvas.getContext('2d')
    if (context === null) return undefined
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const dots = context.getImageData(0, 0, canvas.width, canvas.height).data
    let isSolid = true
    for (let at = 3; at < dots.length && isSolid; at += 4) isSolid = dots[at] === 255
    for (const type of isSolid ? ['image/png', 'image/jpeg'] : ['image/png']) {
      const made = await canvas.convertToBlob({ type, quality: 0.9 })
      const picture = known(new Uint8Array(await made.arrayBuffer()), most)
      if (picture !== undefined) return picture
    }
  }
  return undefined
}
