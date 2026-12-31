import { Result, Schema } from 'effect'
import type { Context } from '../../kernel/define/edit.ts'
import { isUpTo } from '../../kernel/define/formats.ts'
import { CommentId, Moment, PersonId, UserText } from '../../kernel/define/ids.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { type Refusal, refuse } from '../../kernel/define/refusal.ts'
import { trimmed } from '../../kernel/define/rewriting.ts'
import type { Comment, HasMargin } from '../model/margin.ts'

export const At = Schema.String.check(Schema.isMinCodePoints(1), isUpTo(2_000)).annotate({
  description:
    'A place. On a frame: its ID, or b_1/0.25/0.5 for a point in it, as shares of its width and height. On a connector: its ID, or e_1/0.4 for a point along it, from 0 at its start to 1 at its end. On the board itself: board/120/-40 for x 120, y -40',
})
export const CommentSaid = Schema.String.check(Schema.isMinCodePoints(1), isUpTo(200)).annotate({
  description: 'The ID of the comment, as a reading shows it',
})
export const Words = trimmed.check(Schema.isMinCodePoints(1), isUpTo(10_000))
export interface Signed {
  readonly by: PersonId
  readonly byName: UserText
  readonly when: Moment
}
export const signed = ({
  author,
  authorName,
  now,
}: Pick<Context, 'author' | 'authorName' | 'now'>): Signed | Refusal<'invalid'> => {
  const by = readAs(PersonId, author)
  return Result.isSuccess(by)
    ? { by: by.success, byName: mustBe(UserText, authorName ?? author), when: mustBe(Moment, now) }
    : refuse('invalid', 'Only a person who is signed in can do this')
}
export const noPlace = (at: string): Refusal<'deleted'> =>
  refuse('deleted', `There is no place ${at} in this file. Read the outline to see what there is`)
export function commentSaid({ margin }: Pick<HasMargin, 'margin'>, id: string): Comment | Refusal<'deleted'> {
  return (
    margin.comments.find((c) => c.id === id || c.replies.some((r) => r.id === id)) ??
    refuse('deleted', `There is no comment ${id}. Read the comments again`)
  )
}
export const commentThere = ({ margin }: Pick<HasMargin, 'margin'>, id: CommentId): Refusal<'deleted'> | undefined =>
  margin.comments.some((c) => c.id === id)
    ? undefined
    : refuse('deleted', 'This comment is not there any more. Read the comments again')
export const newComment = (ids: Context['ids']): CommentId => mustBe(CommentId, `m_${ids.next()}`)
