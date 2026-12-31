import { Schema } from 'effect'
import { CommentId, listOf, type NonEmpty, record } from '../../kernel/define/ids.ts'
import { placeFrom, type Touch } from '../../kernel/define/place.ts'
import { Comment, type HasMargin, type WritesMargin } from '../model/margin.ts'

export const MarginChange = record({
  comments: Schema.optional(
    listOf(
      record({
        id: CommentId,
        to: Schema.NullOr(Comment),
        /** What it was, so that only the difference is put back. Older changes do not say. */
        from: Schema.optional(Schema.NullOr(Comment)),
      }),
    ),
  ),
})
export type MarginChange = typeof MarginChange.Type
export const commentPlace = (id: string): ReturnType<typeof placeFrom> => placeFrom(`comments/${id}`)
export function marginTouches({ margin }: Pick<HasMargin, 'margin'>, { comments = [] }: MarginChange): NonEmpty<Touch> {
  const touches = comments.flatMap(({ id, to, from }): readonly Touch[] => {
    if (!to || !from) return whole({ id, to })
    const parts = differing(from, to).map((part): Touch => ({ writes: commentPlace(`${id}/${part}`), what: 'content' }))
    return [
      { uses: commentPlace(id), what: 'existence' },
      ...parts,
      ...(from.open === to.open ? [] : [{ writes: commentPlace(id), what: 'format' } as const]),
    ]
  })
  const [first = { uses: placeFrom('comments'), what: 'existence' }, ...rest] = touches
  return [first, ...rest]

  function whole({ id, to }: { readonly id: CommentId; readonly to: Comment | null }): readonly Touch[] {
    return [
      { writes: commentPlace(id), what: to === null ? 'existence' : 'content' },
      ...(to === null || margin.comments.some((comment) => comment.id === id)
        ? []
        : [{ uses: placeFrom(to.at), what: 'existence' } as const]),
    ]
  }
}
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
/** The IDs of the replies that differ, and "text" if the words of the comment itself do. */
function differing(from: Comment, to: Comment): readonly string[] {
  const replies = (one: Comment) => new Map(one.replies.map((reply) => [reply.id, reply])),
    [old, next] = [replies(from), replies(to)]
  return [
    ...(from.text === to.text && same(from.mentions, to.mentions) ? [] : ['text']),
    ...new Set([...old.keys(), ...next.keys()].filter((id) => !same(old.get(id), next.get(id)))),
  ]
}
/** The same change to a discussion that went on in the meantime: what others wrote and closed stays. */
function merged(now: Comment, from: Comment, to: Comment): Comment {
  const changed = new Set(differing(from, to)),
    { mentions, ...rest } = now,
    words = changed.has('text') ? to : { text: now.text, mentions }
  const replies = now.replies.filter(({ id }) => !changed.has(id))
  for (const [at, reply] of to.replies.entries()) {
    if (!changed.has(reply.id)) continue
    const later = new Set(to.replies.slice(at + 1).map(({ id }) => id)),
      before = replies.findIndex(({ id }) => later.has(id))
    // What people think of it is theirs, so it stays as it is now.
    const { reactions: _then, ...said } = reply,
      { reactions } = now.replies.find(({ id }) => id === reply.id) ?? reply
    replies.splice(before < 0 ? replies.length : before, 0, { ...said, ...(reactions && { reactions }) })
  }
  return {
    ...rest,
    text: words.text,
    ...(words.mentions === undefined ? {} : { mentions: words.mentions }),
    open: from.open === to.open ? now.open : to.open,
    replies,
  }
}
export function changeMargin({ margin }: WritesMargin, { comments = [] }: MarginChange): MarginChange {
  return {
    comments: comments.map(({ id, to, from }) => {
      const now = margin.comments.find((comment) => comment.id === id),
        next = now && from && to ? merged(now, from, to) : to
      margin.put(id, next ?? undefined)
      return { id, to: now ?? null, from: next }
    }),
  }
}
