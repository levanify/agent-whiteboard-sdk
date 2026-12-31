import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { oneBy } from '../../kernel/define/one-by.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { type Board, type BoardReader, called } from '../../model/frame.ts'
import { rescale, resize } from '../../model/frame-change.ts'
import { pictureHeight, scaledInk } from '../../model/media.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const resizePicture = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'resizePicture',
  role: 'editor',
  says: 'Give a picture or a drawing another width. The height follows from it',
  stored: oneBy('kind', [resize, rescale]),
  input: record({ id: Schema.String, width: Schema.Finite.check(Schema.isGreaterThan(0)) }),
  example: { id: 'b_1', width: 240 },
  resolve: (state, { id, width }) => {
    const key = readAs(objectId, id)
    const item = Result.isSuccess(key) ? state.frames.get(key.success) : undefined
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    if (item.artwork === undefined || item.artwork.kind === 'link')
      return refuse('invalid', `${called(item)} is not a picture or a drawing. Use resizeFrame`)
    if (item.artwork.kind === 'ink') {
      const { height, artwork } = item
      const drawn = readAs(rescale, {
        kind: 'drawing',
        id,
        before: { width: item.width, height, artwork },
        after: scaledInk(artwork, item.width, height, width),
      })
      return Result.isSuccess(drawn) ? drawn.success : refuse('invalid', 'Choose a size that the drawing can have')
    }
    const before = { width: item.width, height: item.height },
      after = { width, height: pictureHeight(item.artwork, width) }
    const result = readAs(resize, { kind: 'size', id, before, after })
    return Result.isSuccess(result) ? result.success : refuse('invalid', 'Choose a representable picture size')
  },
})
