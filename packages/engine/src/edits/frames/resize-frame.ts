import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { resize } from '../../model/frame-change.ts'
import { proportioned, proportionNames } from '../../model/section.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const resizeFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'resizeFrame',
  role: 'editor',
  says: 'Give a frame another size: a width and a height, or proportions such as 16:9 for a section that will be a slide or a page. Its top left corner stays. For a picture use resizePicture',
  stored: resize,
  input: record({
    id: Schema.String,
    width: Schema.optional(Schema.Finite.check(Schema.isGreaterThan(0))),
    height: Schema.optional(Schema.Finite.check(Schema.isGreaterThan(0))),
    proportions: Schema.optional(
      Schema.Literals(proportionNames).annotate({
        description:
          'Instead of a width and a height. It stays as wide as it is and gets the height that fits, or gets larger if its contents need more',
      }),
    ),
  }).check(
    Schema.makeFilter(
      ({ width, height, proportions }) =>
        proportions === undefined
          ? width !== undefined && height !== undefined
          : width === undefined && height === undefined,
      { message: 'Give a width and a height, or proportions' },
    ),
  ),
  example: { id: 'b_1', width: 320, height: 200 },
  resolve: (state, { id, width, height, proportions }) => {
    const key = readAs(objectId, id),
      item = Result.isSuccess(key) ? state.frames.get(key.success) : undefined
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    if (item.artwork !== undefined && item.artwork.kind !== 'link')
      return refuse('invalid', 'This is a picture or a drawing. Use resizePicture, which keeps its proportions')
    const after = proportions === undefined ? { width, height } : proportioned(state, item, proportions)
    const before = { width: item.width, height: item.height }
    const result = readAs(resize, { kind: 'size', id, before, after })
    return Result.isSuccess(result) ? result.success : refuse('invalid', 'Choose a representable size')
  },
})
