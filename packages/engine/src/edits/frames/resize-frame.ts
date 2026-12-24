import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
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
    id: z.string(),
    width: z.number().positive().optional(),
    height: z.number().positive().optional(),
    proportions: z
      .enum(proportionNames)
      .optional()
      .describe(
        'Instead of a width and a height. It stays as wide as it is and gets the height that fits, or gets larger if its contents need more',
      ),
  }).refine(
    ({ width, height, proportions }) =>
      proportions === undefined
        ? width !== undefined && height !== undefined
        : width === undefined && height === undefined,
    'Give a width and a height, or proportions',
  ),
  example: { id: 'b_1', width: 320, height: 200 },
  resolve: (state, { id, width, height, proportions }) => {
    const key = objectId.safeParse(id),
      item = key.success ? state.frames.get(key.data) : undefined
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    if (item.artwork !== undefined && item.artwork.kind !== 'link')
      return refuse('invalid', 'This is a picture or a drawing. Use resizePicture, which keeps its proportions')
    const after = proportions === undefined ? { width, height } : proportioned(state, item, proportions)
    const before = { width: item.width, height: item.height }
    const result = resize.safeParse({ kind: 'size', id, before, after })
    return result.success ? result.data : refuse('invalid', 'Choose a representable size')
  },
})
