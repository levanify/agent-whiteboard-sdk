import type { Context } from '../../kernel/define/edit.ts'
import { type Refusal, refuse } from '../../kernel/define/refusal.ts'
import { type PictureSize, pictureSize } from './picture-size.ts'

export interface NewPicture extends PictureSize {
  readonly bytes: Uint8Array
}
const most = 50 * 1024 * 1024,
  mostDots = 200_000_000
export function uploadedPicture(context: Pick<Context, 'upload'>, id: string): NewPicture | Refusal<'invalid'> {
  const bytes = context.upload(id)
  if (bytes === undefined) return refuse('invalid', `There is no upload "${id}". Upload the picture first`)
  if (bytes.length > most) return refuse('invalid', 'That picture is larger than 50 MB')
  const size = pictureSize(bytes)
  if (size === undefined)
    return refuse('invalid', 'That file is not a PNG, JPEG, GIF or BMP picture. Save it as one of those first')
  if (size.across * size.down > mostDots) return refuse('invalid', 'That picture has more than 200 million dots')
  return { ...size, bytes }
}
