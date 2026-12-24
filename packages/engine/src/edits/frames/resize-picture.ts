import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { resize } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const resizePicture = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'resizePicture',
  role: 'editor',
  says: 'Resize a picture proportionally',
  stored: resize,
  input: record({ id: z.string(), width: z.number().positive() }),
  example: { id: 'b_1', width: 240 },
  resolve: (state, { id, width }) => {
    const key = objectId.safeParse(id)
    const item = key.success ? state.frames.get(key.data) : undefined
    if (item?.artwork?.kind !== 'picture') return refuse('deleted', 'Choose an existing picture')
    const before = { width: item.width, height: item.height },
      after = { width, height: (width * item.artwork.down) / item.artwork.across }
    const result = resize.safeParse({ kind: 'size', id, before, after })
    return result.success ? result.data : refuse('invalid', 'Choose a representable picture size')
  },
})
