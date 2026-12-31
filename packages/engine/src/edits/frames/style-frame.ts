import { Result, Schema, Struct } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { oneBy } from '../../kernel/define/one-by.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { restyle, reviseNote } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { style, styleProblem, written, writtenExtras } from '../../model/style.ts'
import { frameChange } from '../undo/restore-frame.ts'

const note = Schema.optional(
  record({
    width: Schema.Finite.check(Schema.isGreaterThan(0)),
    height: Schema.Finite.check(Schema.isGreaterThan(0)),
    owner: Schema.optional(Schema.Literals(['self', 'clear'])),
  }).annotate({
    description:
      'Resize a sticky note. Set owner to self to claim an unassigned note, or clear to release your own attribution. Omit to preserve attribution.',
  }),
)
export const styleFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'styleFrame',
  role: 'editor',
  says: 'Set the whole style of a frame. What is left out goes back to its usual look. Use restyleFrames to change only a part of it',
  input: record({
    id: Schema.String,
    ...written,
    ...Schema.Struct(Struct.map(Schema.Struct(writtenExtras).fields, Schema.optional)).fields,
    note,
  }),
  stored: oneBy('kind', [restyle, reviseNote]),
  example: { id: 'b_1', preset: 'note', fill: '#ffdd66', colour: '#102040', size: 16, bold: false, italic: false },
  resolve: (state, { id, note, ...input }, context) => {
    const key = readAs(objectId, id),
      result = readAs(style, input)
    if (Result.isFailure(result)) return styleProblem(result.failure)
    const item = Result.isSuccess(key) ? state.frames.get(key.success) : undefined
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    if (note !== undefined) {
      if (result.success.preset !== 'note')
        return refuse('invalid', 'Choose the note preset for sticky note dimensions')
      const owner = item.noteOwner ?? null
      if (note.owner !== undefined && owner !== null && owner !== context.author)
        return refuse('locked', 'Only the attributed person can release this note')
      const updated = readAs(reviseNote, {
        kind: 'note',
        id,
        before: { width: item.width, height: item.height, style: item.style ?? null, owner },
        after: {
          width: note.width,
          height: note.height,
          style: result.success,
          owner: note.owner === 'self' ? context.author : note.owner === 'clear' ? null : owner,
        },
      })
      return Result.isSuccess(updated)
        ? updated.success
        : refuse('invalid', 'Choose positive note dimensions and a signed-in author')
    }
    return mustBe(restyle, { kind: 'style', id, before: item.style ?? null, after: result.success })
  },
})
