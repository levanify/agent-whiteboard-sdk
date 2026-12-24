import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { resize } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const resizeFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'resizeFrame',
  role: 'editor',
  says: 'Give a frame another size. Its top left corner stays. For a picture use resizePicture',
  stored: resize,
  input: record({ id: z.string(), width: z.number().positive(), height: z.number().positive() }),
  example: { id: 'b_1', width: 320, height: 200 },
  resolve: (state, { id, width, height }) => {
    const key = objectId.safeParse(id),
      item = key.success ? state.frames.get(key.data) : undefined
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    if (item.artwork !== undefined) return refuse('invalid', 'Choose a frame that is not a picture or a drawing')
    const before = { width: item.width, height: item.height }
    const result = resize.safeParse({ kind: 'size', id, before, after: { width, height } })
    return result.success ? result.data : refuse('invalid', 'Choose a representable size')
  },
})
