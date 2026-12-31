import { defineEdit } from '../../../kernel/define/edit.ts'
import { exactly } from '../../../kernel/define/exactly.ts'
import { CommentId, Moment, PersonId, record, UserText } from '../../../kernel/define/ids.ts'
import { placeFrom } from '../../../kernel/define/place.ts'
import { mustBe } from '../../../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../../../kernel/define/refusal.ts'
import { At, newComment, noPlace, signed, Words } from '../../changing/margin-asks.ts'
import { commentPlace } from '../../changing/margin-changes.ts'
import { mentioned } from '../../changing/mentions.ts'
import { type HasMargin, Mentions, type WritesMargin } from '../../model/margin.ts'
import { marginUndo } from './put-margin-back.ts'

export const addComment = defineEdit<HasMargin, WritesMargin>()({
  name: 'addComment',
  version: 1,
  role: 'commenter',
  says: 'Start a discussion on a frame, on a connector or on an empty place of the board. It goes with its frame or connector when that moves. @ and the name of somebody who can open the board mentions them.',
  input: exactly({ at: At, text: Words }),
  stored: record({
    id: CommentId,
    at: UserText,
    by: PersonId,
    byName: UserText,
    when: Moment,
    text: UserText,
    mentions: Mentions,
  }),
  refuses: ['deleted'],
  resolve: (file, { at, text }, context) => {
    const anchor = file.anchorFor(at),
      who = signed(context)
    if (anchor === undefined) return noPlace(at)
    return isRefusal(who)
      ? who
      : { id: newComment(context.ids), at: anchor, ...who, text: mustBe(UserText, text), ...mentioned(text, context) }
  },
  check: (file, { at }) =>
    file.addressOf(at) === undefined
      ? refuse('deleted', 'That place is not there any more. Read the board again')
      : undefined,
  touches: (_file, { id, at }) => [
    { writes: commentPlace(id), what: 'content' },
    { uses: placeFrom(at), what: 'existence' },
  ],
  apply: (file, { mentions, ...comment }) =>
    marginUndo(file, {
      comments: [
        {
          id: comment.id,
          to: { ...comment, open: true, replies: [], ...(mentions === undefined ? {} : { mentions }) },
        },
      ],
    }),
  example: { at: 'b_1', text: 'Is this still the plan?' },
})
