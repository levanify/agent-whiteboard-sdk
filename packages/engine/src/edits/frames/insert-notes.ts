import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { imported } from '../../model/flow.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { firstStyle } from '../../model/style.ts'
import type { Theme } from '../../model/theme.ts'
import { flowChange, mostFrames } from '../undo/restore-flow.ts'

export { mostFrames as mostNotes } from '../undo/restore-flow.ts'

export const noteGrid = { side: 180, gap: 20 } as const
const noteColumns = (count: number): number => Math.ceil(Math.sqrt(count))
/** Smaller letters for a longer text, so that it still fits on a note. */
export const noteLetters = (text: string): number => (text.length <= 110 ? 16 : text.length <= 220 ? 12 : 9)

/** A new sticky note with its top left at a point. */
export const newNote = (id: string, label: string, x: number, y: number, theme?: Theme) => ({
  id,
  parent: null,
  x,
  y,
  width: noteGrid.side,
  height: noteGrid.side,
  label,
  clip: true,
  locked: false,
  style: { ...firstStyle('note', theme), size: noteLetters(label) },
})

export const insertNotes = defineEdit<BoardReader, Board>()({
  ...flowChange,
  name: 'insertNotes',
  role: 'editor',
  says: `Add up to ${mostFrames} sticky notes at once, one for each text, in rows from the top left`,
  stored: imported,
  input: z.strictObject({
    notes: z.array(z.string().max(32767)).min(1).max(mostFrames),
    x: z.number().describe('The left edge of the first note'),
    y: z.number().describe('The top edge of the first note'),
    columns: z.int().min(1).max(mostFrames).optional().describe('Notes in a row. Without it, about as many as rows'),
    fill: z.string().optional().describe('A hex colour. Without it they are yellow, or have the colour of the theme'),
  }),
  example: { notes: ['Faster search', 'Dark mode', 'Fewer clicks'], x: 0, y: 0, columns: 3 },
  resolve: (state, { notes, x, y, columns = noteColumns(notes.length), fill }, context) => {
    const step = noteGrid.side + noteGrid.gap
    const change = imported.safeParse({
      insert: true,
      frames: notes.map((label, i) => {
        const id = `b_${context.ids.next().replace(/[^a-zA-Z0-9]/g, '')}`,
          note = newNote(id, label, x + (i % columns) * step, y + Math.floor(i / columns) * step, state.theme)
        return fill === undefined ? note : { ...note, style: { ...note.style, fill } }
      }),
      edges: [],
    })
    return change.success
      ? change.data
      : refuse('invalid', 'Choose a place on the board that numbers can reach, and a hex colour such as #c4dcfb')
  },
})
