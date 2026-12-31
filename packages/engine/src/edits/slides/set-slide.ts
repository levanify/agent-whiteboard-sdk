import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { exactly } from '../../kernel/define/exactly.ts'
import { isUpTo } from '../../kernel/define/formats.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { objectId } from '../../model/spatial-index.ts'
import { newScript, scriptOf, slidesChange } from '../undo/restore-slides.ts'

export const setSlide = defineEdit<BoardReader, Board>()({
  ...slidesChange,
  name: 'setSlide',
  role: 'editor',
  says: 'Write the speaker notes of a slide, or let what is in it appear one part at a time. Everybody who can open the board can read the notes',
  input: exactly({
    id: Schema.String,
    notes: Schema.optional(
      Schema.String.check(isUpTo(10_000)).annotate({
        description: 'Empty takes them away. Left out, they stay',
      }),
    ),
    staged: Schema.optional(
      Schema.Boolean.annotate({ description: 'Whether its parts appear one after another. Left out, it stays' }),
    ),
  }),
  stored: newScript,
  example: { id: 'b_1', notes: 'Start with the numbers of last year', staged: true },
  resolve: (state, { id, notes, staged }) => {
    const key = readAs(objectId, id),
      item = Result.isSuccess(key) ? state.frames.get(key.success) : undefined
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    const before = scriptOf(item)
    return mustBe(newScript, {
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
