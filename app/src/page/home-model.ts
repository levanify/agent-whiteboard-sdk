import { type MessageOf, type Plain, updating } from '@agent-whiteboard/react'
import type { Shelf } from './folders.tsx'
import type { Listed } from './server.ts'

export type Order = 'updated' | 'created' | 'title'
export interface Model {
  readonly text: string
  readonly shelf: Shelf
  readonly order: Order
  readonly showsKeys: boolean
  /** Where a new board goes. */
  readonly organization: string | undefined
  /** The board that was thrown away last, to bring it back at once. */
  readonly thrown: Listed | undefined
}
export type Command =
  | { readonly _tag: 'LookFor'; readonly text: string }
  | { readonly _tag: 'Throw'; readonly id: string }
  | { readonly _tag: 'BringBack'; readonly id: string }
interface Messages {
  readonly Searched: { readonly text: string }
  readonly ShelfChosen: { readonly shelf: Shelf }
  readonly OrderPicked: { readonly order: Order }
  readonly KeysTurned: { readonly shows: boolean }
  readonly OrganizationPicked: { readonly organization: string }
  readonly ThrownAway: { readonly board: Listed }
  readonly BroughtBack: Plain
  readonly ThrownDismissed: Plain
}
export type Message = MessageOf<Messages>

const before: Readonly<Record<Order, (a: Listed, b: Listed) => number>> = {
  updated: (a, b) => b.updated.localeCompare(a.updated),
  created: (a, b) => b.created.localeCompare(a.created),
  title: (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }),
}
const wordsOf = ({ text }: Pick<Model, 'text'>): readonly string[] => text.toLowerCase().split(/\s+/).filter(Boolean)
export const isLooking = (model: Pick<Model, 'text'>): boolean => wordsOf(model).length > 0
/** The boards of the chosen folder, or those with these words in the name or, by `hits`, on the board. */
export function shownOf(
  boards: readonly Listed[],
  model: Pick<Model, 'text' | 'shelf' | 'order'>,
  hits: ReadonlyMap<string, unknown>,
): readonly Listed[] {
  const words = wordsOf(model),
    { shelf, order } = model
  return boards
    .filter((board) =>
      words.length > 0
        ? hits.has(board.id) || words.every((word) => board.title.toLowerCase().includes(word))
        : shelf === 'all' || (shelf === 'starred' ? board.starred : board.folder === shelf),
    )
    .toSorted(before[order])
}
export const begin = (organization: string | undefined): Model => ({
  ...{ text: '', shelf: 'all', order: 'updated', showsKeys: false },
  ...{ organization, thrown: undefined },
})
export const update = updating<Model, Command, Messages>({
  Searched: (model, { text }) => [{ ...model, text }, [{ _tag: 'LookFor', text: text.trim() }]],
  ShelfChosen: (model, { shelf }) => [{ ...model, shelf }, []],
  OrderPicked: (model, { order }) => [{ ...model, order }, []],
  KeysTurned: (model, { shows }) => [{ ...model, showsKeys: shows }, []],
  OrganizationPicked: (model, { organization }) => [{ ...model, organization }, []],
  ThrownAway: (model, { board }) => [{ ...model, thrown: board }, [{ _tag: 'Throw', id: board.id }]],
  BroughtBack: (model) => [
    { ...model, thrown: undefined },
    model.thrown === undefined ? [] : [{ _tag: 'BringBack', id: model.thrown.id }],
  ],
  ThrownDismissed: (model) => [{ ...model, thrown: undefined }, []],
})
