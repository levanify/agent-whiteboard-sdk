import { defineEdit } from '../../../kernel/define/edit.ts'
import { exactly } from '../../../kernel/define/exactly.ts'
import { CommentId, record } from '../../../kernel/define/ids.ts'
import { isRefusal, refuse } from '../../../kernel/define/refusal.ts'
import { CommentSaid, commentSaid, commentThere } from '../../changing/margin-asks.ts'
import { commentPlace } from '../../changing/margin-changes.ts'
import type { HasMargin, WritesMargin } from '../../model/margin.ts'
import { marginUndo } from './put-margin-back.ts'

export const deleteComment = defineEdit<HasMargin, WritesMargin>()({
  name: 'deleteComment',
  version: 1,
  role: 'commenter',
  says: 'Delete your own thread or reply. Owners can delete any.',
  input: exactly({ comment: CommentSaid }),
  stored: record({ comment: CommentId, part: CommentId }),
  refuses: ['deleted', 'not_yours'],
  resolve: (file, { comment }, { author, isOwner }) => {
    const on = commentSaid(file, comment)
    if (isRefusal(on)) return on
    const part = on.id === comment ? on : (on.replies.find((r) => r.id === comment) ?? on)
    return part.by === author || isOwner === true
      ? { comment: on.id, part: part.id }
      : refuse(
          'not_yours',
          `${part.byName} wrote this comment. Only they, or an owner of the file, can delete it. resolveComment closes it`,
        )
  },
  check: (file, { comment, part }) =>
    commentThere(file, comment) ??
    (file.margin.comments.some((c) => c.id === part || c.replies.some((r) => r.id === part))
      ? undefined
      : refuse('deleted', 'This reply is not there any more')),
  touches: (_file, { comment, part }) => [
    { writes: commentPlace(part === comment ? comment : `${comment}/${part}`), what: 'existence' },
  ],
  apply: (file, { comment, part }) => {
    const on = file.margin.comments.find((c) => c.id === comment)
    return marginUndo(
      file,
      on === undefined
        ? {}
        : {
            comments: [
              {
                id: comment,
                to: part === comment ? null : { ...on, replies: on.replies.filter((r) => r.id !== part) },
              },
            ],
          },
    )
  },
  example: { comment: 'm_1' },
})
