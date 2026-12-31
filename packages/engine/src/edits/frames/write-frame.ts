import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { exactly } from '../../kernel/define/exactly.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { contentMarks } from '../../layout/content.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { rewrite } from '../../model/frame-change.ts'
import { hasLook, wordsOf } from '../../model/run.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const writeFrame = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'writeFrame',
  role: 'editor',
  says: 'Write the whole label of a frame in parts that can look different. What a part leaves out is as in the style of the frame. To change only words, use renameFrame, which keeps the looks',
  stored: rewrite,
  input: exactly({
    id: Schema.String,
    runs: Schema.Array(
      exactly({
        text: Schema.String,
        bold: Schema.optional(Schema.Boolean),
        italic: Schema.optional(Schema.Boolean),
        underline: Schema.optional(Schema.Boolean),
        strike: Schema.optional(Schema.Boolean),
        colour: Schema.optional(Schema.String.annotate({ description: 'Such as #c22f2f' })),
        link: Schema.optional(Schema.String.annotate({ description: 'https, http or mailto' })),
      }),
    )
      .check(Schema.isMaxLength(5_000))
      .annotate({ description: 'Together they are the label, with \\n for a new line' }),
  }),
  example: {
    id: 'b_1',
    runs: [{ text: 'Ship it ' }, { text: 'today', bold: true, colour: '#c22f2f' }, { text: ', see the plan' }],
  },
  resolve: (state, { id: key, runs }) => {
    const id = readAs(objectId, key),
      item = Result.isSuccess(id) ? state.frames.get(id.success) : undefined
    if (item === undefined) return refuse('deleted', 'Choose an existing frame')
    if (item.artwork !== undefined || contentMarks(item) !== undefined)
      return refuse('invalid', 'Only a label can have several looks. Use renameFrame here')
    const change = readAs(rewrite, {
      kind: 'text',
      id: item.id,
      before: { label: item.label, runs: item.runs ?? null },
      after: { label: wordsOf(runs), runs: runs.some(hasLook) ? runs : null },
    })
    return Result.isSuccess(change)
      ? change.success
      : refuse('invalid', 'Use up to 32767 letters, hex colours, and whole links that start with https, http or mailto')
  },
})
