import { Result, Schema } from 'effect'
import { base64 } from '../../drawing/charts/base64.ts'
import { uploadedPicture } from '../../drawing/pictures/uploaded-picture.ts'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { readAs } from '../../kernel/define/read-as.ts'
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
  input: record({ id: Schema.String, upload: Schema.String, alt }),
  example: { id: 'b_1', upload: 'asset', alt: 'The harbour at dawn' },
  resolve: (state, { id, upload, alt }, context) => {
    const key = readAs(objectId, id),
      item = Result.isSuccess(key) ? state.frames.get(key.success) : undefined
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    if (item.artwork?.kind !== 'picture') return refuse('invalid', `${called(item)} is not a picture`)
    const picture = uploadedPicture(context, upload)
    if (isRefusal(picture)) return picture
    if (picture.bytes.length > byteLimit) return refuse('invalid', 'Choose an inline picture of at most two MiB')
    const { across, down, type } = picture,
      before = pictureFaceOf(item)
    const result = readAs(revisePicture, {
      kind: 'picture',
      id,
      before,
      after: { ...before, height: pictureHeight(picture, item.width), crop: undefined, alt: alt?.trim() || undefined },
      source: {
        replaces: fingerprint(item.artwork.data),
        by: { across, down, type, data: base64(picture.bytes) },
      },
    })
    return Result.isSuccess(result)
      ? result.success
      : refuse('invalid', 'This picture is too high for its width on the board. Make it narrower first')
  },
})
