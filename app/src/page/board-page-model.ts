import { type MessageOf, type Plain, updating } from '@agent-whiteboard/react'
import type { ImportWork } from './import-work.ts'
import type { Changed } from './server.ts'

/** What is open around a board. The board itself and its editor know the rest. */
export interface Model {
  readonly showsHistory: boolean
  /** What History did to the board, for as long as that is the newest change. */
  readonly restored: { readonly change: Changed; readonly says: string } | undefined
  /** What a phone has behind `More`. */
  readonly showsRest: boolean
  readonly chosen: readonly string[]
  readonly work: ImportWork | undefined
}
export type Command =
  { readonly _tag: 'Adopt'; readonly change: string } | { readonly _tag: 'Undo'; readonly change: string }
interface Messages {
  readonly HistoryOpened: Plain
  readonly HistoryClosed: Plain
  readonly Restored: { readonly change: Changed; readonly says: string }
  readonly RestoreUndone: Plain
  readonly RestoreDismissed: Plain
  readonly RestTurned: Plain
  readonly RestClosed: Plain
  readonly Chose: { readonly ids: readonly string[] }
  readonly ImportBegan: { readonly work: ImportWork }
  readonly ImportEnded: Plain
}
export type Message = MessageOf<Messages>
export const begin = (): Model => ({
  ...{ showsHistory: false, restored: undefined, showsRest: false },
  ...{ chosen: [], work: undefined },
})
export const update = updating<Model, Command, Messages>({
  HistoryOpened: (model) => [{ ...model, showsHistory: true }, []],
  HistoryClosed: (model) => [{ ...model, showsHistory: false }, []],
  Restored: (model, { change, says }) => [
    { ...model, restored: { change, says }, showsHistory: false },
    [{ _tag: 'Adopt', change: change.id }],
  ],
  RestoreUndone: (model) => [
    { ...model, restored: undefined },
    model.restored === undefined ? [] : [{ _tag: 'Undo', change: model.restored.change.id }],
  ],
  RestoreDismissed: (model) => [{ ...model, restored: undefined }, []],
  RestTurned: (model) => [{ ...model, showsRest: !model.showsRest }, []],
  RestClosed: (model) => [model.showsRest ? { ...model, showsRest: false } : model, []],
  Chose: (model, { ids }) => [{ ...model, chosen: ids }, []],
  ImportBegan: (model, { work }) => [{ ...model, work }, []],
  ImportEnded: (model) => [{ ...model, work: undefined }, []],
})
