import { z } from 'zod'
import type { Context } from '../../kernel/define/edit.ts'
import { CommentId, Moment, PersonId, UserText } from '../../kernel/define/ids.ts'
import { type Refusal, refuse } from '../../kernel/define/refusal.ts'
import type { Comment, HasMargin } from '../model/margin.ts'

export const At = z
  .string()
  .min(1)
  .max(2_000)
  .describe('A place, as a reading of the board shows it: a frame ID, or b_1/0.25/0.5 for a point in it')
export const CommentSaid = z.string().min(1).max(200).describe('The ID of the comment, as a reading shows it')
export const Words = z.string().trim().min(1).max(10_000)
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
  const by = PersonId.safeParse(author)
  return by.success
    ? { by: by.data, byName: UserText.parse(authorName ?? author), when: Moment.parse(now) }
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
export const newComment = (ids: Context['ids']): CommentId => CommentId.parse(`m_${ids.next()}`)
