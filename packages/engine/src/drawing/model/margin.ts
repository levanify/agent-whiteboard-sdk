import { z } from 'zod'
import { Amount, ArtifactId, CommentId, Moment, PersonId, UserText, lastingId, listOf, record, type LastingIdSchema, type Place } from '../../kernel/define/ids.ts'
import { placeFrom } from '../../kernel/define/place.ts'

export const LinkId: LastingIdSchema<'LinkId', 'l_'> = lastingId('LinkId', 'l_')
export type LinkId = z.infer<typeof LinkId>
export const SourceId: LastingIdSchema<'SourceId', 'o_'> = lastingId('SourceId', 'o_')
export type SourceId = z.infer<typeof SourceId>

const Reply = record({ id: CommentId, by: PersonId, byName: UserText, when: Moment, text: UserText })
export const Comment = record({
  id: CommentId,
  at: UserText,
  by: PersonId,
  byName: UserText,
  when: Moment,
  text: UserText,
  open: z.boolean(),
  replies: listOf(Reply),
  from: ArtifactId.optional(),
})
export type Comment = z.infer<typeof Comment>

export const LinkedAmount = z.union([Amount, UserText, z.null()])
export const LinkFeeds = record({
  part: z.enum(['table', 'columns', 'labels', 'outer', 'name', 'values', 'x', 'y', 'size', 'texts', 'ids']),
  series: listOf(Amount),
  across: z.boolean().optional(),
  level: Amount.optional(),
  names: listOf(UserText).optional(),
})
export type LinkFeeds = z.infer<typeof LinkFeeds>
export const Link = record({
  id: LinkId,
  at: UserText,
  kind: z.enum(['derived_from', 'embeds']),
  artifact: ArtifactId,
  address: UserText,
  revision: Amount,
  mark: UserText,
  value: LinkedAmount,
  shown: UserText,
  format: UserText.optional(),
  ownFormat: UserText.optional(),
  state: z.enum(['current', 'changed', 'gone', 'not_checked_yet']),
  confirmedBy: PersonId.optional(),
  feeds: LinkFeeds.optional(),
})
export type Link = z.infer<typeof Link>
export const Source = record({
  id: SourceId,
  at: UserText,
  upload: UserText.optional(),
  web: UserText.optional(),
  page: Amount.optional(),
  quote: UserText.optional(),
  note: UserText.optional(),
  by: PersonId,
  when: Moment,
})
export type Source = z.infer<typeof Source>

export const StoredMargin = record({ comments: listOf(Comment), links: listOf(Link), sources: listOf(Source) })
export type StoredMargin = z.infer<typeof StoredMargin>

export interface MarginReader {
  readonly comments: readonly Comment[]
  readonly links: readonly Link[]
  readonly sources: readonly Source[]
}
export function whereItShows({ sources }: MarginReader, place: Place): Place {
  const at = sources.find((s) => place === `sources/${s.id}`)?.at
  return at === undefined ? place : placeFrom(at)
}
export const WordsThere = record({ text: UserText, nth: Amount, of: Amount })
export type WordsThere = z.infer<typeof WordsThere>
export interface HasMargin {
  readonly margin: MarginReader
  readonly anchorFor: (address: string) => UserText | undefined
  readonly addressOf: (anchor: UserText) => string | undefined
  readonly commentAnchorFor?: (address: string) => UserText | undefined
  readonly whyNoComment?: (anchor: UserText) => string | undefined
  readonly wordsAt?: (anchor: UserText) => WordsThere | undefined
  readonly anchorNow?: (anchor: UserText, words: WordsThere | undefined) => UserText | undefined
  readonly textAt?: (anchor: UserText) => UserText | undefined
  readonly sourceWithout?: (source: Source, gone: UserText) => readonly Source[]
}
export interface WritesMargin extends HasMargin {
  readonly margin: Margin
  readonly showAt?: (anchor: UserText, text: UserText) => void
}

export class Margin implements MarginReader {
  #now: StoredMargin
  constructor(stored: StoredMargin = { comments: [], links: [], sources: [] }) {
    this.#now = {
      comments: [...stored.comments].sort(byId),
      links: [...stored.links].sort(byId),
      sources: [...stored.sources].sort(byId),
    }
  }
  get comments(): readonly Comment[] {
    return this.#now.comments
  }
  get links(): readonly Link[] {
    return this.#now.links
  }
  get sources(): readonly Source[] {
    return this.#now.sources
  }
  get stored(): StoredMargin {
    return this.#now
  }
  readonly putComment = (id: CommentId, next: Comment | undefined): Comment | undefined => {
    const before = this.#now.comments.find((x) => x.id === id)
    this.#now = { ...this.#now, comments: put(this.#now.comments, id, next) }
    return before
  }
  readonly putLink = (id: LinkId, next: Link | undefined): Link | undefined => {
    const before = this.#now.links.find((x) => x.id === id)
    this.#now = { ...this.#now, links: put(this.#now.links, id, next) }
    return before
  }
  readonly putSource = (id: SourceId, next: Source | undefined): Source | undefined => {
    const before = this.#now.sources.find((x) => x.id === id)
    this.#now = { ...this.#now, sources: put(this.#now.sources, id, next) }
    return before
  }
}
interface Named {
  readonly id: string
}
const byId = (a: Named, b: Named): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
const put = <T extends Named>(list: readonly T[], id: string, next: T | undefined): readonly T[] =>
  next === undefined
    ? list.filter((x) => x.id !== id)
    : list.some((x) => x.id === id)
      ? list.map((x) => (x.id === id ? next : x))
      : [...list, next].sort(byId)
