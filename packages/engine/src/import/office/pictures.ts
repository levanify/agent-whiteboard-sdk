import type { z } from 'zod'
import { pictureSize } from '../../drawing/pictures/picture-size.ts'
import type { frame } from '../../model/frame.ts'
import { byteLimit, pictureHeight } from '../../model/media.ts'
import { base64 } from '../../xml/base64.ts'
import type { Notes } from '../notes.ts'
import type { OfficePackage } from './package.ts'
import { Unreadable } from './unreadable.ts'

/**
 * Turns a picture into one that a board can hold, of at most so many bytes. Nothing if that is not possible, as for
 * the drawings of Windows. A browser and a server each do it in their own way.
 */
export type MakePicture = (bytes: Uint8Array, most: number) => Promise<Uint8Array | undefined>
export type Draft = z.input<typeof frame>
type Drawn = Extract<NonNullable<Draft['artwork']>, { kind: 'picture' }>
export interface Shown {
  /** The part of the file that holds it. */
  readonly part: string
  /** How much of it is cut off at each side, from 0 to 1. */
  readonly cut?: Readonly<Record<'left' | 'top' | 'right' | 'bottom', number>> | undefined
  readonly look?: Pick<Drawn, 'corner' | 'border' | 'alt'>
}
export type WithPicture = Draft & { readonly shown?: Shown | undefined }
/** All pictures of one change, so that it is not too large for the server. */
const mostTogether = 7 * 1024 * 1024

/** Shares the room out. A small picture takes what it needs, and the large ones share the rest. */
export function shares(sizes: ReadonlyMap<string, { readonly bytes: number; readonly times: number }>, room: number) {
  const each = new Map<string, number>()
  let left = room,
    count = [...sizes.values()].reduce((sum, { times }) => sum + times, 0)
  for (const [name, { bytes, times }] of [...sizes].sort(([, a], [, b]) => a.bytes - b.bytes)) {
    const most = Math.floor(Math.min(byteLimit, left / count))
    each.set(name, most)
    left -= Math.min(bytes, most) * times
    count -= times
  }
  return each
}
/** Puts the pictures into the frames that show them. */
export async function withPictures(
  drafts: readonly WithPicture[],
  file: OfficePackage,
  make: MakePicture,
  notes: Notes,
): Promise<readonly Draft[]> {
  const sizes = new Map<string, { bytes: number; times: number }>()
  for (const { shown } of drafts) {
    if (shown === undefined) continue
    const known = sizes.get(shown.part)
    if (known !== undefined) known.times++
    else sizes.set(shown.part, { bytes: file.sizeOf(shown.part), times: 1 })
  }
  if (sizes.size > 1_000)
    throw new Unreadable('too_large', 'There are more than 1,000 pictures. Choose less of the file')
  const made = new Map<string, Omit<Drawn, 'kind'>>()
  for (const [part, most] of shares(sizes, mostTogether)) {
    file.clock.check()
    const bytes = await file.bytes(part),
      picture = bytes && (await make(bytes, most)),
      size = picture && pictureSize(picture)
    if (picture === undefined || size === undefined || picture.length > most) continue
    made.set(part, { type: size.type, across: size.across, down: size.down, data: base64(picture) })
  }
  return drafts.map(({ shown, ...draft }) => {
    if (shown === undefined) return draft
    const picture = made.get(shown.part)
    if (picture === undefined) {
      notes.add('A picture of a kind that a board cannot show became an empty box')
      return { ...draft, label: shown.look?.alt?.slice(0, 200) || 'Picture' }
    }
    const { across, down } = picture,
      { left = 0, top = 0, right = 0, bottom = 0 } = shown.cut ?? {}
    const part = (from: number, to: number, dots: number) => {
      const start = Math.min(dots - 1, Math.max(0, Math.round(from * dots)))
      return [start, Math.max(1, Math.min(dots, Math.round(dots * (1 - to))) - start)] as const
    }
    const [x, width] = part(left, right, across),
      [y, height] = part(top, bottom, down),
      crop = width === across && height === down ? undefined : { x, y, width, height },
      high = pictureHeight({ across, down, crop }, draft.width)
    if (Math.abs(high - draft.height) > draft.height * 0.03)
      notes.add('A stretched picture has its own proportions again')
    return {
      ...draft,
      y: draft.y + (draft.height - high) / 2,
      height: high,
      artwork: { kind: 'picture', ...picture, ...(crop === undefined ? {} : { crop }), ...shown.look },
    }
  })
}
