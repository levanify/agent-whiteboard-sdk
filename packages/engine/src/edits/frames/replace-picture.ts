import { z } from 'zod'
import { base64 } from '../../drawing/charts/base64.ts'
import { uploadedPicture } from '../../drawing/pictures/uploaded-picture.ts'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { type Board, type BoardReader, called } from '../../model/frame.ts'
import { pictureFaceOf, revisePicture } from '../../model/frame-change.ts'
import { byteLimit, fingerprint, pictureHeight } from '../../model/media.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'
import { alt } from './insert-picture.ts'

export const replacePicture = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'replacePicture',
  role: 'editor',
  says: 'Put another uploaded picture in the place of one on the board. Its place, width, corners, border and connectors stay. The crop and the text for people who cannot see it go, as they belong to the old picture',
  stored: revisePicture,
  input: record({ id: z.string(), upload: z.string(), alt }),
  example: { id: 'b_1', upload: 'asset', alt: 'The harbour at dawn' },
  resolve: (state, { id, upload, alt }, context) => {
    const key = objectId.safeParse(id),
      item = key.success ? state.frames.get(key.data) : undefined
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    if (item.artwork?.kind !== 'picture') return refuse('invalid', `${called(item)} is not a picture`)
    const picture = uploadedPicture(context, upload)
    if (isRefusal(picture)) return picture
    if (picture.bytes.length > byteLimit) return refuse('invalid', 'Choose an inline picture of at most two MiB')
    const { across, down, type } = picture,
      before = pictureFaceOf(item)
    const result = revisePicture.safeParse({
      kind: 'picture',
      id,
      before,
      after: { ...before, height: pictureHeight(picture, item.width), crop: undefined, alt: alt?.trim() || undefined },
      source: {
        replaces: fingerprint(item.artwork.data),
        by: { across, down, type, data: base64(picture.bytes) },
      },
    })
    return result.success
      ? result.data
      : refuse('invalid', 'This picture is too high for its width on the board. Make it narrower first')
  },
})
