import { defineEdit } from '../../../kernel/define/edit.ts'
import { exactly } from '../../../kernel/define/exactly.ts'
import { CommentId, record, UserText } from '../../../kernel/define/ids.ts'
import { mustBe } from '../../../kernel/define/must-be.ts'
import { isRefusal, refuse } from '../../../kernel/define/refusal.ts'
import { CommentSaid, commentSaid, commentThere, Words } from '../../changing/margin-asks.ts'
import { commentPlace } from '../../changing/margin-changes.ts'
import { mentioned } from '../../changing/mentions.ts'
import { type HasMargin, Mentions, type WritesMargin } from '../../model/margin.ts'
import { marginUndo } from './put-margin-back.ts'

export const editComment = defineEdit<HasMargin, WritesMargin>()({
  name: 'editComment',
  version: 1,
  role: 'commenter',
  says: 'Edit your own comment or reply.',
  input: exactly({ comment: CommentSaid, text: Words }),
  stored: record({ comment: CommentId, part: CommentId, text: UserText, mentions: Mentions }),
  refuses: ['deleted', 'not_yours'],
  resolve: (file, { comment, text }, context) => {
    const on = commentSaid(file, comment)
    if (isRefusal(on)) return on
    const part = on.id === comment ? on : (on.replies.find((r) => r.id === comment) ?? on)
    return part.by === context.author
      ? { comment: on.id, part: part.id, text: mustBe(UserText, text), ...mentioned(text, context) }
      : refuse('not_yours', `${part.byName} wrote this comment, and only they can change it. Reply to it`)
  },
  check: (file, { comment, part }) =>
    commentThere(file, comment) ??
    (file.margin.comments.some((c) => c.id === part || c.replies.some((r) => r.id === part))
      ? undefined
      : refuse('deleted', 'This reply is not there any more')),
  touches: (_file, { comment, part }) => [
    { writes: commentPlace(`${comment}/${part === comment ? 'text' : part}`), what: 'content' },
    { uses: commentPlace(comment), what: 'existence' },
  ],
  apply: (file, { comment, part, text, mentions }) => {
    const on = file.margin.comments.find((c) => c.id === comment)
    const reworded = <T extends { readonly mentions?: Mentions }>({ mentions: _before, ...words }: T) => ({
      ...words,
      text,
      ...(mentions === undefined ? {} : { mentions }),
    })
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
                    ? reworded(on)
                    : { ...on, replies: on.replies.map((r) => (r.id === part ? reworded(r) : r)) },
              },
            ],
          },
    )
  },
  example: { comment: 'm_1', text: 'Does this include the new region and Spain?' },
})
