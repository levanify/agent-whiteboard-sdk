import { CommentId, listOf, Moment, PersonId, record, UserText } from '../../../kernel/define/ids.ts'
import { defineEdit } from '../../../kernel/define/edit.ts'
import { isRefusal, refuse } from '../../../kernel/define/refusal.ts'
import { placeFrom } from '../../../kernel/define/place.ts'
import { z } from 'zod'
import { At, newComment, noPlace, signed, Words } from '../../changing/margin-asks.ts'
import { commentPlace } from '../../changing/margin-changes.ts'
import { WordsThere, type HasMargin, type WritesMargin } from '../../model/margin.ts'
import { marginUndo } from './put-margin-back.ts'

export const addComment = defineEdit<HasMargin, WritesMargin>()({
  name: 'addComment',
  version: 1,
  role: 'commenter',
  says: 'Start a discussion at a place.',
  input: z.strictObject({
    at: At,
    text: Words,
    notify: z.array(z.string()).max(50).optional().describe('The IDs of people to tell'),
  }),
  stored: record({
    id: CommentId,
    at: UserText,
    by: PersonId,
    byName: UserText,
    when: Moment,
    text: UserText,
    notify: listOf(PersonId),
    words: WordsThere.optional(),
  }),
  refuses: ['deleted', 'in_the_way', 'changed_since'],
  resolve: (file, { at, text, notify = [] }, context) => {
    const anchor = (file.commentAnchorFor ?? file.anchorFor)(at),
      words = anchor === undefined ? undefined : file.wordsAt?.(anchor),
      who = signed(context),
      told = notify.map((id) => PersonId.safeParse(id))
    if (anchor === undefined) return noPlace(at)
    if (isRefusal(who)) return who
    if (told.some((t) => !t.success)) return refuse('invalid', 'One of the people to tell is not an ID of a person')
    return {
      id: newComment(context.ids),
      at: anchor,
      ...who,
      text: UserText.parse(text),
      notify: told.flatMap((t) => (t.success ? [t.data] : [])),
      ...(words === undefined ? {} : { words }),
    }
  },
  check: (file, { at, words }) => {
    const why = file.whyNoComment?.(at)
    if (file.addressOf(at) === undefined)
      return refuse('deleted', 'That place is not there any more. Read the file again')
    if (why !== undefined) return refuse('in_the_way', why)
    return file.anchorNow !== undefined && file.anchorNow(at, words) === undefined
      ? refuse('changed_since', 'The words that the comment is about have changed since. Read that place again')
      : undefined
  },
  touches: (_file, { id, at }) => [
    { writes: commentPlace(id), what: 'content' },
    { uses: placeFrom(at), what: 'existence' },
  ],
  apply: (file, { notify: _notify, words, ...comment }) =>
    marginUndo(file, {
      comments: [
        {
          id: comment.id,
          to: { ...comment, at: file.anchorNow?.(comment.at, words) ?? comment.at, open: true, replies: [] },
        },
      ],
    }),
  example: { at: 'Revenue!C12', text: 'Does this include the new region?' },
})
