import { z } from 'zod'
import { base64 } from '../../drawing/charts/base64.ts'
import { uploadedPicture } from '../../drawing/pictures/uploaded-picture.ts'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { create } from '../../model/frame-change.ts'
import { byteLimit } from '../../model/media.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const insertPicture = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'insertPicture',
  role: 'editor',
  says: 'Insert an uploaded picture at its original aspect ratio',
  stored: create,
  input: record({ upload: z.string(), x: z.number(), y: z.number(), width: z.number().positive(), label: z.string() }),
  example: { upload: 'asset', x: 0, y: 0, width: 200, label: 'Photo' },
  resolve: (_state, { upload, x, y, width, label }, context) => {
    const picture = uploadedPicture(context, upload)
    if (isRefusal(picture)) return picture
    if (picture.bytes.length > byteLimit) return refuse('invalid', 'Choose an inline picture of at most two MiB')
    const { across, down, type } = picture
    const artwork = { kind: 'picture', across, down, type, data: base64(picture.bytes) }
    const id = 'b_' + context.ids.next().replace(/[^a-zA-Z0-9]/g, '')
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
    const result = create.safeParse({ kind: 'create', item })
    return result.success ? result.data : refuse('invalid', 'Choose valid picture dimensions and a label')
  },
})
