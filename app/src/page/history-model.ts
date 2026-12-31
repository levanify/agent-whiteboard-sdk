import { type MessageOf, updating } from '@agent-whiteboard/react'
import type { Moment } from './server.ts'
import type { Wanted } from './versions.ts'

export const everyone = ''
export interface Model {
  /** The place of a person in the list of authors, or everyone. */
  readonly author: string
  readonly wanted: Wanted
  /** What was read after the first page of changes. */
  readonly older: readonly Moment[]
  /** There is nothing before these. */
  readonly isEnd: boolean
  /** Goes up with each other list, so that an answer for the list before is left out. */
  readonly turn: number
}
export type Command =
  { readonly _tag: 'Show'; readonly wanted: Wanted } | { readonly _tag: 'Load'; readonly author: string }
interface Messages {
  readonly Wished: { readonly wanted: Wanted }
  /** Somebody chose a moment in the list. What it is compared with stays. */
  readonly MomentChosen: { readonly at: number }
  readonly AuthorPicked: { readonly author: string }
  readonly OlderCame: { readonly turn: number; readonly moments: readonly Moment[] }
}
export type Message = MessageOf<Messages>
const wishing = (model: Model, wanted: Wanted): readonly [Model, readonly Command[]] => [
  { ...model, wanted },
  [{ _tag: 'Show', wanted }],
]
interface Author {
  readonly by: string
  readonly byName: string
}
/** Which changes to ask for: of one person or of all, and before a revision or the newest. */
export function queryOf(author: Author | undefined, before?: number): string {
  const asked = new URLSearchParams()
  if (author !== undefined) {
    asked.set('by', author.by)
    asked.set('byName', author.byName)
  }
  if (before !== undefined) asked.set('before', String(before))
  return asked.toString()
}
export const begin = (latest: number): Model => ({
  ...{ author: everyone, wanted: { at: latest } },
  ...{ older: [], isEnd: false, turn: 0 },
})
export const update = updating<Model, Command, Messages>({
  Wished: (model, { wanted }) => wishing(model, wanted),
  MomentChosen(model, { at }) {
    const { wanted } = model
    return wishing(model, { at, with: wanted.with === at ? undefined : wanted.with })
  },
  AuthorPicked: (model, { author }) => [
    { ...model, author, older: [], isEnd: false, turn: model.turn + 1 },
    [{ _tag: 'Load', author }],
  ],
  OlderCame: (model, { turn, moments }) => [
    turn === model.turn ? { ...model, older: [...model.older, ...moments], isEnd: moments.length === 0 } : model,
    [],
  ],
})
