import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { z } from 'zod'
import type { Board, BoardReader } from '../../model/frame.ts'
import { restyle, reviseNote } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { preset, style } from '../../model/style.ts'
import { frameChange } from '../undo/restore-frame.ts'

const note = record({
  width: z.number().positive(),
  height: z.number().positive(),
  owner: z.enum(['self', 'clear']).optional(),
})
  .optional()
  .describe(
    'Resize a sticky note. Set owner to self to claim an unassigned note, or clear to release your own attribution. Omit to preserve attribution.',
  )
export const styleFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'styleFrame',
  role: 'editor',
  says: 'Set the frame shape, fill and label style',
  input: record({
    id: z.string(),
    preset,
    fill: z.string(),
    colour: z.string(),
    size: z.number(),
    degrees: z.number().optional(),
    bold: z.boolean(),
    italic: z.boolean(),
    note,
  }),
  stored: z.discriminatedUnion('kind', [restyle, reviseNote]),
  example: { id: 'b_1', preset: 'note', fill: '#ffdd66', colour: '#102040', size: 16, bold: false, italic: false },
  resolve: (state, { id, note, ...input }, context) => {
    const key = objectId.safeParse(id),
      result = style.safeParse(input)
    if (!key.success || !result.success)
      return refuse('invalid', 'Choose a valid ID, hex colors, positive size up to 1000 and a turn within 360 degrees')
    const item = state.frames.get(key.data)
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    if (note !== undefined) {
      if (result.data.preset !== 'note') return refuse('invalid', 'Choose the note preset for sticky note dimensions')
      const owner = item.noteOwner ?? null
      if (note.owner !== undefined && owner !== null && owner !== context.author)
        return refuse('locked', 'Only the attributed person can release this note')
      const updated = reviseNote.safeParse({
        kind: 'note',
        id,
        before: { width: item.width, height: item.height, style: item.style ?? null, owner },
        after: {
          width: note.width,
          height: note.height,
          style: result.data,
          owner: note.owner === 'self' ? context.author : note.owner === 'clear' ? null : owner,
        },
      })
      return updated.success
        ? updated.data
        : refuse('invalid', 'Choose positive note dimensions and a signed-in author')
    }
    return restyle.parse({ kind: 'style', id, before: item.style ?? null, after: result.data })
  },
})
