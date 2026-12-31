import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { exactly } from '../../kernel/define/exactly.ts'
import { isUpTo } from '../../kernel/define/formats.ts'
import { readAs } from '../../kernel/define/read-as.ts'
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
  input: exactly({
    notes: Schema.Array(Schema.String.check(isUpTo(32767))).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(mostFrames),
    ),
    x: Schema.Finite.annotate({ description: 'The left edge of the first note' }),
    y: Schema.Finite.annotate({ description: 'The top edge of the first note' }),
    columns: Schema.optional(
      Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(mostFrames)).annotate({
        description: 'Notes in a row. Without it, about as many as rows',
      }),
    ),
    fill: Schema.optional(
      Schema.String.annotate({
        description: 'A hex colour. Without it they are yellow, or have the colour of the theme',
      }),
    ),
  }),
  example: { notes: ['Faster search', 'Dark mode', 'Fewer clicks'], x: 0, y: 0, columns: 3 },
  resolve: (state, { notes, x, y, columns = noteColumns(notes.length), fill }, context) => {
    const step = noteGrid.side + noteGrid.gap
    const change = readAs(imported, {
      insert: true,
      frames: notes.map((label, i) => {
        const id = `b_${context.ids.next().replace(/[^a-zA-Z0-9]/g, '')}`,
          note = newNote(id, label, x + (i % columns) * step, y + Math.floor(i / columns) * step, state.theme)
        return fill === undefined ? note : { ...note, style: { ...note.style, fill } }
      }),
      edges: [],
    })
    return Result.isSuccess(change)
      ? change.success
      : refuse('invalid', 'Choose a place on the board that numbers can reach, and a hex colour such as #c4dcfb')
  },
})
