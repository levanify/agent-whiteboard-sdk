import type { Picture } from '@agent-whiteboard/engine'
import type { Command } from './frame-properties.tsx'

/** What the form for a picture holds, as it is typed. */
export interface PictureFields {
  readonly radius: string
  readonly thick: string
  readonly colour: string
  readonly says: string
}
export const fieldsOf = ({ border, corner, alt }: Picture): PictureFields => ({
  radius: String(corner ?? 0),
  thick: String(border?.width ?? 0),
  colour: border?.colour ?? '#192738',
  says: alt ?? '',
})
type Look = Omit<Extract<Command, { readonly edit: 'setPicture' }>, 'edit' | 'id'>
/** Only what the form changes about a picture, or nothing. */
export function newLook(picture: Picture, { radius, thick, colour, says }: PictureFields): Look | undefined {
  const { border } = picture,
    corner = picture.corner ?? 0,
    alt = picture.alt ?? '',
    width = Number(thick)
  const look: Look = {
    ...(Number(radius) === corner ? {} : { corner: Number(radius) }),
    ...(width === (border?.width ?? 0) && (width === 0 || colour === border?.colour)
      ? {}
      : { border: width > 0 ? { colour, width } : null }),
    ...(says.trim() === alt ? {} : { alt: says.trim() === '' ? null : says }),
  }
  return Object.keys(look).length > 0 ? look : undefined
}
