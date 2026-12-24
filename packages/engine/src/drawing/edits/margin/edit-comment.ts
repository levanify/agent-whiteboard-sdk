import { CommentId, record, UserText } from '../../../kernel/define/ids.ts'
import { defineEdit } from '../../../kernel/define/edit.ts'
import { isRefusal, refuse } from '../../../kernel/define/refusal.ts'
import { z } from 'zod'
import { CommentSaid, commentSaid, commentThere, Words } from '../../changing/margin-asks.ts'
import { commentPlace } from '../../changing/margin-changes.ts'
import type { HasMargin, WritesMargin } from '../../model/margin.ts'
import { marginUndo } from './put-margin-back.ts'

export const editComment = defineEdit<HasMargin, WritesMargin>()({
  name: 'editComment',
  version: 1,
  role: 'commenter',
  says: 'Edit your own comment or reply.',
  input: z.strictObject({ comment: CommentSaid, text: Words }),
  stored: record({ comment: CommentId, part: CommentId, text: UserText }),
  refuses: ['deleted', 'not_yours'],
  resolve: (file, { comment, text }, { author }) => {
    const on = commentSaid(file, comment)
    if (isRefusal(on)) return on
    const part = on.id === comment ? on : (on.replies.find((r) => r.id === comment) ?? on)
    return part.by === author
      ? { comment: on.id, part: part.id, text: UserText.parse(text) }
      : refuse('not_yours', `${part.byName} wrote this comment, and only they can change it. Reply to it`)
  },
  check: (file, { comment, part }) =>
    commentThere(file, comment) ??
    (file.margin.comments.some((c) => c.id === part || c.replies.some((r) => r.id === part))
      ? undefined
      : refuse('deleted', 'This reply is not there any more')),
  touches: (_file, { comment, part }) => [
    { writes: commentPlace(part === comment ? comment : `${comment}/${part}`), what: 'content' },
  ],
  apply: (file, { comment, part, text }) => {
    const on = file.margin.comments.find((c) => c.id === comment)
    return marginUndo(
      file,
      on === undefined
        ? {}
        : {
            comments: [
              {
                id: comment,
                to:
                  part === comment
                    ? { ...on, text }
                    : { ...on, replies: on.replies.map((r) => (r.id === part ? { ...r, text } : r)) },
              },
            ],
          },
    )
  },
  example: { comment: 'm_1', text: 'Does this include the new region and Spain?' },
})
