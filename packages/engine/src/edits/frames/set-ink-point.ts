import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { redraw } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const setInkPoint = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'setInkPoint',
  role: 'editor',
  says: 'Set one stroke sample in local coordinates',
  stored: redraw,
  input: record({ id: z.string(), index: z.int().nonnegative(), x: z.number(), y: z.number(), pressure: z.number() }),
  example: { id: 'b_1', index: 1, x: 20, y: 10, pressure: 1 },
  resolve: (state, { id, index, ...point }) => {
    const key = objectId.safeParse(id)
    const before = key.success ? state.frames.get(key.data)?.artwork : undefined
    if (before?.kind !== 'ink' || before.samples[index] === undefined)
      return refuse('deleted', 'Choose an existing stroke sample')
    const after = { ...before, samples: before.samples.map((p, i) => (i === index ? point : p)) }
    const result = redraw.safeParse({ kind: 'artwork', id, before, after })
    return result.success ? result.data : refuse('invalid', 'Choose local coordinates and positive pressure up to one')
  },
})
