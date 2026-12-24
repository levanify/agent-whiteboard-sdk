import type { z } from 'zod'
import { CommentId, listOf, type NonEmpty, record } from '../../kernel/define/ids.ts'
import { placeFrom, type Touch } from '../../kernel/define/place.ts'
import { Comment, type HasMargin, type WritesMargin } from '../model/margin.ts'

export const MarginChange = record({
  comments: listOf(record({ id: CommentId, to: Comment.nullable() })).optional(),
})
export type MarginChange = z.infer<typeof MarginChange>
export const commentPlace = (id: string): ReturnType<typeof placeFrom> => placeFrom(`comments/${id}`)
export function marginTouches({ margin }: Pick<HasMargin, 'margin'>, { comments = [] }: MarginChange): NonEmpty<Touch> {
  const touches = comments.flatMap(({ id, to }): readonly Touch[] => [
    { writes: commentPlace(id), what: to === null ? 'existence' : 'content' },
    ...(to === null || margin.comments.some((comment) => comment.id === id)
      ? []
      : [{ uses: placeFrom(to.at), what: 'existence' } as const]),
  ])
  const [first = { uses: placeFrom('comments'), what: 'existence' }, ...rest] = touches
  return [first, ...rest]
}
export function changeMargin({ margin }: WritesMargin, { comments = [] }: MarginChange): MarginChange {
  return { comments: comments.map(({ id, to }) => ({ id, to: margin.put(id, to ?? undefined) ?? null })) }
}
