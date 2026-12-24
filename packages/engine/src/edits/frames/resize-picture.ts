import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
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
  stored: z.discriminatedUnion('kind', [resize, rescale]),
  input: record({ id: z.string(), width: z.number().positive() }),
  example: { id: 'b_1', width: 240 },
  resolve: (state, { id, width }) => {
    const key = objectId.safeParse(id)
    const item = key.success ? state.frames.get(key.data) : undefined
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    if (item.artwork === undefined || item.artwork.kind === 'link')
      return refuse('invalid', `${called(item)} is not a picture or a drawing. Use resizeFrame`)
    if (item.artwork.kind === 'ink') {
      const { height, artwork } = item
      const drawn = rescale.safeParse({
        kind: 'drawing',
        id,
        before: { width: item.width, height, artwork },
        after: scaledInk(artwork, item.width, height, width),
      })
      return drawn.success ? drawn.data : refuse('invalid', 'Choose a size that the drawing can have')
    }
    const before = { width: item.width, height: item.height },
      after = { width, height: pictureHeight(item.artwork, width) }
    const result = resize.safeParse({ kind: 'size', id, before, after })
    return result.success ? result.data : refuse('invalid', 'Choose a representable picture size')
  },
})
