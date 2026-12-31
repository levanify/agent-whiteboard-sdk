import { Result, Schema } from 'effect'
import { base64 } from '../../drawing/charts/base64.ts'
import { uploadedPicture } from '../../drawing/pictures/uploaded-picture.ts'
import { defineEdit } from '../../kernel/define/edit.ts'
import { isUpTo } from '../../kernel/define/formats.ts'
import { record } from '../../kernel/define/ids.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { create } from '../../model/frame-change.ts'
import { byteLimit } from '../../model/media.ts'
import { newFrameId, ownId } from '../../model/own-id.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const alt = Schema.optional(
  Schema.String.check(isUpTo(2000)).annotate({
    description: 'What it shows, for people who cannot see it and for agents',
  }),
)
export const insertPicture = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'insertPicture',
  role: 'editor',
  says: 'Put a picture on the board. Upload it first with upload_picture. The height follows from the width',
  stored: create,
  input: record({
    id: ownId,
    upload: Schema.String,
    x: Schema.Finite,
    y: Schema.Finite,
    width: Schema.Finite.check(Schema.isGreaterThan(0)),
    label: Schema.String,
    alt,
  }),
  example: { upload: 'asset', x: 0, y: 0, width: 200, label: 'Photo', alt: 'The harbour at dusk' },
  resolve: (state, { id: own, upload, x, y, width, label, alt }, context) => {
    const picture = uploadedPicture(context, upload)
    if (isRefusal(picture)) return picture
    if (picture.bytes.length > byteLimit) return refuse('invalid', 'Choose an inline picture of at most two MiB')
    const { across, down, type } = picture
    const artwork = {
      kind: 'picture',
      across,
      down,
      type,
      data: base64(picture.bytes),
      ...(alt?.trim() ? { alt: alt.trim() } : {}),
    }
    const id = newFrameId(state, own, context)
    if (isRefusal(id)) return id
    const item = {
      id,
      x,
      y,
      width,
      height: (width * down) / across,
      label,
      artwork,
      parent: null,
      locked: false,
      clip: true,
    }
    const result = readAs(create, { kind: 'create', item })
    return Result.isSuccess(result)
      ? result.success
      : refuse('invalid', 'Use a smaller width, a place closer to the middle of the board and a shorter label')
  },
})
