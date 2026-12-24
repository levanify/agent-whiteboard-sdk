import { CommentId, listOf, record, UserText, type NonEmpty } from '../../kernel/define/ids.ts'
import { placeFrom, type Touch } from '../../kernel/define/place.ts'
import type { z } from 'zod'
import { Comment, Link, LinkId, Source, SourceId, type HasMargin, type WritesMargin } from '../model/margin.ts'

export const MarginChange = record({
  comments: listOf(record({ id: CommentId, to: Comment.nullable() })).optional(), links: listOf(record({ id: LinkId, to: Link.nullable() })).optional(), sources: listOf(record({ id: SourceId, to: Source.nullable() })).optional(),
  texts: listOf(record({ at: UserText, text: UserText })).optional(),
})
export type MarginChange = z.infer<typeof MarginChange>
export const commentPlace = (id: string): ReturnType<typeof placeFrom> => placeFrom(`comments/${id}`)
export function marginTouches({ margin }: Pick<HasMargin, 'margin'>, { comments = [], links = [], sources = [], texts = [] }: MarginChange): NonEmpty<Touch> {
  const touches: Touch[] = comments.map((c) => ({ writes: commentPlace(c.id), what: c.to === null ? 'existence' : 'content' }))
  for (const { id, to } of comments) { const at = to?.at; if (at !== undefined && !margin.comments.some((c) => c.id === id)) touches.push({ uses: placeFrom(at), what: 'existence' }) }
  for (const { id, to } of links) { const at = to?.at ?? margin.links.find((l) => l.id === id)?.at; if (at !== undefined) touches.push({ writes: placeFrom(at), what: 'content' }) }
  for (const { id, to } of sources) { const at = to?.at ?? margin.sources.find((s) => s.id === id)?.at; touches.push({ writes: placeFrom(`sources/${id}`), what: 'content' }); if (at !== undefined) touches.push({ uses: placeFrom(at), what: 'content' }) }
  for (const { at } of texts) touches.push({ writes: placeFrom(at), what: 'content' })
  const [first = { uses: placeFrom('comments'), what: 'existence' }, ...rest] = touches
  return [first, ...rest]
}
export function changeMargin(file: WritesMargin, { comments = [], links = [], sources = [], texts = [] }: MarginChange): MarginChange {
  const { margin } = file, before = [...texts].reverse().flatMap(({ at }) => { const text = file.textAt?.(at); return text === undefined ? [] : [{ at, text }] })
  const back = {
    comments: comments.map(({ id, to }) => { const at = margin.comments.find((c) => c.id === id)?.at; return { id, to: margin.putComment(id, to === null ? undefined : { ...to, at: at ?? to.at }) ?? null } }), links: links.map(({ id, to }) => ({ id, to: margin.putLink(id, to ?? undefined) ?? null })), sources: sources.map(({ id, to }) => ({ id, to: margin.putSource(id, to ?? undefined) ?? null })),
  }
  for (const { at, text } of texts) file.showAt?.(at, text)
  return { ...(back.comments.length === 0 ? {} : { comments: back.comments }), ...(back.links.length === 0 ? {} : { links: back.links }), ...(back.sources.length === 0 ? {} : { sources: back.sources }), ...(before.length === 0 ? {} : { texts: before }) }
}
