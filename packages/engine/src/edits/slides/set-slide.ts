import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { objectId } from '../../model/spatial-index.ts'
import { newScript, scriptOf, slidesChange } from '../undo/restore-slides.ts'

export const setSlide = defineEdit<BoardReader, Board>()({
  ...slidesChange,
  name: 'setSlide',
  role: 'editor',
  says: 'Write the speaker notes of a slide, or let what is in it appear one part at a time. Everybody who can open the board can read the notes',
  input: z.strictObject({
    id: z.string(),
    notes: z.string().max(10_000).optional().describe('Empty takes them away. Left out, they stay'),
    staged: z.boolean().optional().describe('Whether its parts appear one after another. Left out, it stays'),
  }),
  stored: newScript,
  example: { id: 'b_1', notes: 'Start with the numbers of last year', staged: true },
  resolve: (state, { id, notes, staged }) => {
    const key = objectId.safeParse(id),
      item = key.success ? state.frames.get(key.data) : undefined
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    const before = scriptOf(item)
    return newScript.parse({
      kind: 'script',
      id: item.id,
      before,
      after: {
        notes: notes === undefined ? before.notes : notes.trim() === '' ? null : notes,
        staged: staged ?? before.staged,
      },
    })
  },
})
