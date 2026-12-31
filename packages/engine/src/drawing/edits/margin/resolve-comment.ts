import { Schema } from 'effect'
import { defineEdit } from '../../../kernel/define/edit.ts'
import { exactly } from '../../../kernel/define/exactly.ts'
import { CommentId, record } from '../../../kernel/define/ids.ts'
import { isRefusal } from '../../../kernel/define/refusal.ts'
import { CommentSaid, commentSaid, commentThere } from '../../changing/margin-asks.ts'
import { commentPlace } from '../../changing/margin-changes.ts'
import type { HasMargin, WritesMargin } from '../../model/margin.ts'
import { marginUndo } from './put-margin-back.ts'

export const resolveComment = defineEdit<HasMargin, WritesMargin>()({
  name: 'resolveComment',
  version: 1,
  role: 'commenter',
  says: 'Close or reopen a discussion.',
  input: exactly({
    comment: CommentSaid,
    open: Schema.optional(Schema.Boolean.annotate({ description: 'true opens it again. Leave it out to close it' })),
  }),
  stored: record({ comment: CommentId, open: Schema.Boolean }),
  refuses: ['deleted'],
  resolve: (file, { comment, open = false }) => {
    const on = commentSaid(file, comment)
    return isRefusal(on) ? on : { comment: on.id, open }
  },
  check: (file, { comment }) => commentThere(file, comment),
  touches: (_file, { comment }) => [
    { writes: commentPlace(comment), what: 'format' },
    { uses: commentPlace(comment), what: 'existence' },
  ],
  apply: (file, { comment, open }) => {
    const on = file.margin.comments.find((c) => c.id === comment)
    return marginUndo(file, on === undefined ? {} : { comments: [{ id: comment, to: { ...on, open } }] })
  },
  example: { comment: 'm_1' },
})
