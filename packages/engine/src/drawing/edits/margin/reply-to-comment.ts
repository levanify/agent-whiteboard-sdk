import { z } from 'zod'
import { defineEdit } from '../../../kernel/define/edit.ts'
import { CommentId, Moment, PersonId, record, UserText } from '../../../kernel/define/ids.ts'
import { isRefusal, refuse } from '../../../kernel/define/refusal.ts'
import { CommentSaid, commentSaid, commentThere, newComment, signed, Words } from '../../changing/margin-asks.ts'
import { commentPlace } from '../../changing/margin-changes.ts'
import { mentioned } from '../../changing/mentions.ts'
import { type HasMargin, Mentions, type WritesMargin } from '../../model/margin.ts'
import { marginUndo } from './put-margin-back.ts'

export const replyToComment = defineEdit<HasMargin, WritesMargin>()({
  name: 'replyToComment',
  version: 1,
  role: 'commenter',
  says: 'Reply to a comment. @ and the name of somebody who can open the board mentions them',
  input: z.strictObject({ comment: CommentSaid, text: Words }),
  stored: record({
    comment: CommentId,
    id: CommentId,
    by: PersonId,
    byName: UserText,
    when: Moment,
    text: UserText,
    mentions: Mentions,
  }),
  refuses: ['deleted', 'resolved'],
  resolve: (file, { comment, text }, context) => {
    const on = commentSaid(file, comment),
      who = signed(context)
    return isRefusal(on)
      ? on
      : isRefusal(who)
        ? who
        : {
            comment: on.id,
            id: newComment(context.ids),
            ...who,
            text: UserText.parse(text),
            ...mentioned(text, context),
          }
  },
  check: (file, { comment }) =>
    commentThere(file, comment) ??
    (file.margin.comments.some((c) => c.id === comment && !c.open)
      ? refuse('resolved', 'This discussion is resolved. Open it again with resolveComment first')
      : undefined),
  touches: (_file, { comment, id }) => [
    { writes: commentPlace(`${comment}/${id}`), what: 'content' },
    { uses: commentPlace(comment), what: 'existence' },
  ],
  apply: (file, { comment, ...reply }) => {
    const on = file.margin.comments.find((c) => c.id === comment)
    return marginUndo(
      file,
      on === undefined ? {} : { comments: [{ id: comment, to: { ...on, replies: [...on.replies, reply] } }] },
    )
  },
  example: { comment: 'm_1', text: 'Yes, since March' },
})
