import { Schema } from 'effect'
import { CommentId, listOf, Moment, PersonId, record, UserText } from '../../kernel/define/ids.ts'
import { reactionsOn } from '../../model/reaction.ts'

export const Mentions = Schema.optional(listOf(record({ id: PersonId, name: UserText })))
export type Mentions = typeof Mentions.Type
const Reply = record({
  id: CommentId,
  by: PersonId,
  byName: UserText,
  when: Moment,
  text: UserText,
  mentions: Mentions,
  reactions: Schema.optional(reactionsOn),
})
export const Comment = record({
  id: CommentId,
  at: UserText,
  by: PersonId,
  byName: UserText,
  when: Moment,
  text: UserText,
  open: Schema.Boolean,
  replies: listOf(Reply),
  mentions: Mentions,
  reactions: Schema.optional(reactionsOn),
})
export type Comment = typeof Comment.Type

export interface MarginReader {
  readonly comments: readonly Comment[]
}
export interface HasMargin {
  readonly margin: MarginReader
  readonly anchorFor: (address: string) => UserText | undefined
  readonly addressOf: (anchor: UserText) => string | undefined
}
export interface WritesMargin extends HasMargin {
  readonly margin: Margin
}

const byId = (a: Comment, b: Comment): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
export class Margin implements MarginReader {
  #comments: readonly Comment[]
  constructor(comments: readonly Comment[] = []) {
    this.#comments = [...comments].sort(byId)
  }
  get comments(): readonly Comment[] {
    return this.#comments
  }
  put(id: CommentId, next: Comment | undefined): Comment | undefined {
    const before = this.#comments.find((comment) => comment.id === id),
      others = this.#comments.filter((comment) => comment.id !== id)
    this.#comments = next === undefined ? others : [...others, next].sort(byId)
    return before
  }
}
