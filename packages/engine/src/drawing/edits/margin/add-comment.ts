import { CommentId, Moment, PersonId, record, UserText } from '../../../kernel/define/ids.ts'
import { defineEdit } from '../../../kernel/define/edit.ts'
import { isRefusal, refuse } from '../../../kernel/define/refusal.ts'
import { placeFrom } from '../../../kernel/define/place.ts'
import { z } from 'zod'
import { At, newComment, noPlace, signed, Words } from '../../changing/margin-asks.ts'
import { commentPlace } from '../../changing/margin-changes.ts'
import { type HasMargin, type WritesMargin } from '../../model/margin.ts'
import { marginUndo } from './put-margin-back.ts'

export const addComment = defineEdit<HasMargin, WritesMargin>()({
  name: 'addComment',
  version: 1,
  role: 'commenter',
  says: 'Start a discussion at a place.',
  input: z.strictObject({ at: At, text: Words }),
  stored: record({
    id: CommentId,
    at: UserText,
    by: PersonId,
    byName: UserText,
    when: Moment,
    text: UserText,
  }),
  refuses: ['deleted'],
  resolve: (file, { at, text }, context) => {
    const anchor = file.anchorFor(at),
      who = signed(context)
    if (anchor === undefined) return noPlace(at)
    return isRefusal(who) ? who : { id: newComment(context.ids), at: anchor, ...who, text: UserText.parse(text) }
  },
  check: (file, { at }) =>
    file.addressOf(at) === undefined
      ? refuse('deleted', 'That place is not there any more. Read the board again')
      : undefined,
  touches: (_file, { id, at }) => [
    { writes: commentPlace(id), what: 'content' },
    { uses: placeFrom(at), what: 'existence' },
  ],
  apply: (file, comment) =>
    marginUndo(file, {
      comments: [
        {
          id: comment.id,
          to: { ...comment, open: true, replies: [] },
        },
      ],
    }),
  example: { at: 'b_1', text: 'Is this still the plan?' },
})
