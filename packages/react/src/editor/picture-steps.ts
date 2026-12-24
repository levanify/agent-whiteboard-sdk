import {
  type BoardReader,
  byteLimit,
  type FileHost,
  type Picture,
  shownFile,
  shownPart,
} from '@agent-whiteboard/engine'
import { phrase } from '../language/phrase.ts'
import { boardPicture } from './any-picture.ts'
import type { Corner } from './changes.ts'
import { turnedBy } from './chosen.ts'
import type { Command, WorldFrame } from './frame-properties.tsx'
import { freePlace } from './steps.ts'

interface Point {
  readonly x: number
  readonly y: number
}
export interface Part extends Point {
  readonly width: number
  readonly height: number
}
interface Sent {
  readonly name: string
  readonly upload: string
  readonly bytes: number
  readonly across: number
  readonly down: number
}

/** Hands one file over to the board, or says what is wrong with it. */
export async function sendPicture(host: FileHost<BoardReader>, file: File): Promise<Sent | string> {
  const picture = await boardPicture(file)
  if (picture === undefined) return phrase('{name} is not a picture that this browser can show.', { name: file.name })
  const { bytes, across, down } = picture,
    upload = await host.sendFile({ bytes: () => Promise.resolve(bytes) })
  return { name: file.name, upload, bytes: bytes.length, across, down }
}

/** The edit that leaves only what shows of a cropped picture, or nothing if it cannot be cut. */
export async function withoutHidden(
  host: Pick<FileHost<BoardReader>, 'sendFile'>,
  id: string,
  picture: Picture,
): Promise<Command | undefined> {
  const bytes = await shownFile(picture)
  if (bytes === undefined) return undefined
  const upload = await host.sendFile({ bytes: () => Promise.resolve(bytes) })
  return { edit: 'replacePicture', id, upload, ...(picture.alt === undefined ? {} : { alt: picture.alt }) }
}

const side = 240,
  gap = 24
type Laid = Omit<Sent, 'bytes'>
/** Pictures side by side in rows, and how large they are together. */
function inRows(pictures: readonly Laid[]) {
  const across = Math.ceil(Math.sqrt(pictures.length)),
    rows = Array.from({ length: Math.ceil(pictures.length / across) }, (_, row) =>
      pictures.slice(row * across, (row + 1) * across).map((picture) => {
        const width = Math.min(side, (side * picture.across) / picture.down)
        return { ...picture, width, height: (width * picture.down) / picture.across }
      }),
    ),
    heights = rows.map((row) => Math.max(...row.map((picture) => picture.height)))
  const widthOf = (row: readonly { readonly width: number }[]) =>
    row.reduce((sum, picture) => sum + picture.width, 0) + gap * (row.length - 1)
  return {
    rows: rows.map((row, i) => ({ pictures: row, width: widthOf(row), height: heights[i] ?? 0 })),
    width: Math.max(...rows.map(widthOf)),
    height: heights.reduce((sum, height) => sum + height, 0) + gap * (rows.length - 1),
  }
}
export function sizeTogether(pictures: readonly Laid[]): { readonly width: number; readonly height: number } {
  const { width, height } = inRows(pictures)
  return { width, height }
}
/**
 * Puts pictures side by side in rows around a point, or beside what is there already. One picture is in the middle.
 */
export function placing(
  pictures: readonly Laid[],
  center: Point,
  taken: Parameters<typeof freePlace>[1] = [],
): readonly Command[] {
  const { rows, width, height } = inRows(pictures),
    corner = freePlace({ x: center.x - width / 2, y: center.y - height / 2, width, height }, taken)
  let y = corner.y
  return rows.flatMap((row) => {
    let x = corner.x + (width - row.width) / 2
    const edits = row.pictures.map(({ name, upload, width }): Command => {
      const at = x
      x += width + gap
      return { edit: 'insertPicture', label: name, upload, width, x: at, y }
    })
    y += row.height + gap
    return edits
  })
}
/** The server takes 12 MB at a time, and pictures grow by a third on the way. */
const most = 3 * byteLimit
export function inBatches(pictures: readonly Sent[]): readonly number[] {
  const counts: number[] = []
  let bytes = 0
  for (const picture of pictures) {
    bytes += picture.bytes
    if (counts.length === 0 || bytes > most) {
      counts.push(0)
      bytes = picture.bytes
    }
    counts[counts.length - 1] = (counts.at(-1) ?? 0) + 1
  }
  return counts
}

const least = 8
/** A corner or a side of the part that is kept. */
export type Grip = Corner | 'n' | 'e' | 's' | 'w'
/** The part of the picture after its box was dragged, by a corner, by a side or as a whole. It stays in the picture. */
export function cropDragged(part: Part, grip: Grip | undefined, by: Point, whole: Part): Part {
  const within = (n: number, low: number, high: number) => Math.round(Math.max(low, Math.min(high, n)))
  const right = part.x + part.width,
    bottom = part.y + part.height
  if (grip === undefined)
    return {
      ...part,
      x: within(part.x + by.x, 0, whole.width - part.width),
      y: within(part.y + by.y, 0, whole.height - part.height),
    }
  const small = { x: Math.min(least, whole.width), y: Math.min(least, whole.height) }
  const x = grip.includes('w') ? within(part.x + by.x, 0, Math.max(0, right - small.x)) : part.x,
    y = grip.includes('n') ? within(part.y + by.y, 0, Math.max(0, bottom - small.y)) : part.y,
    east = grip.includes('e') ? within(right + by.x, Math.min(whole.width, part.x + small.x), whole.width) : right,
    south = grip.includes('s') ? within(bottom + by.y, Math.min(whole.height, part.y + small.y), whole.height) : bottom
  return { x, y, width: east - x, height: south - y }
}
/** A picture that is being cropped. Nothing of it is on the board yet. */
export interface Cropping {
  readonly id: string
  /** The picture as it was when this began. */
  readonly picture: Picture
  readonly part: Part
  /** How far the picture was moved behind its frame, along its own sides, in dots. */
  readonly moved: Point
}
export const cropping = (id: string, picture: Picture): Cropping => ({
  id,
  picture,
  part: shownPart(picture),
  moved: { x: 0, y: 0 },
})
export const isSamePicture = (now: WorldFrame['artwork'], then: Picture): boolean =>
  now?.kind === 'picture' && now.data === then.data && JSON.stringify(now.crop) === JSON.stringify(then.crop)
export const wholeOf = ({ across, down }: Picture): Part => ({ x: 0, y: 0, width: across, height: down })
/** Drags the picture along under its frame, which stays where it is. */
export function pictureDragged(now: Cropping, by: Point): Cropping {
  const part = cropDragged(now.part, undefined, { x: -by.x, y: -by.y }, wholeOf(now.picture))
  return {
    ...now,
    part,
    moved: { x: now.moved.x + now.part.x - part.x, y: now.moved.y + now.part.y - part.y },
  }
}
type Turned = Pick<WorldFrame, 'id' | 'x' | 'y' | 'width' | 'height' | 'style'>
/** A way on the screen as a way along the sides of a turned or flipped frame. */
export function alongSides({ style }: Pick<Turned, 'style'>, by: Point): Point {
  const { x, y } = turnedBy(by, -(style?.degrees ?? 0))
  return { x: style?.flipX === true ? -x : x, y: style?.flipY === true ? -y : y }
}
/** What keeps a crop. Where the picture was moved behind its frame, that frame stays where people see it. */
export function cropped(frame: Turned, { id, picture, part, moved }: Cropping): readonly Command[] {
  const whole = wholeOf(picture),
    from = shownPart(picture),
    scale = frame.width / from.width,
    isWhole = part.width === whole.width && part.height === whole.height,
    isSame = part.width === from.width && part.height === from.height && part.x === from.x && part.y === from.y
  const crop: Command = { edit: 'setPicture', id, crop: isWhole ? null : part }
  if (moved.x === 0 && moved.y === 0) return isSame ? [] : [crop]
  const { flipX, flipY, degrees = 0 } = frame.style ?? {},
    middle = (at: number, size: number, start: number, was: number, by: number) => at + size / 2 - start - was / 2 + by
  const by = turnedBy(
    {
      x: middle(part.x, part.width, from.x, from.width, moved.x) * scale * (flipX === true ? -1 : 1),
      y: middle(part.y, part.height, from.y, from.height, moved.y) * scale * (flipY === true ? -1 : 1),
    },
    degrees,
  )
  const even = (n: number) => Math.round(n * 10_000) / 10_000
  return [
    ...(isSame ? [] : [crop]),
    {
      ...{ edit: 'moveFrame', id },
      x: even(frame.x + frame.width / 2 + by.x - (part.width * scale) / 2),
      y: even(frame.y + frame.height / 2 + by.y - (part.height * scale) / 2),
    },
  ]
}
