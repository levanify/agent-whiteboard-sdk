import type { FrameGroup } from '@agent-whiteboard/engine'
import { type MessageOf, type Plain, updating } from '../controls/model.ts'

export interface Shown {
  readonly id: string
  readonly title: string
  readonly says?: string
  readonly content: FrameGroup
}
/** The templates that a person keeps, with what they typed to find one. */
export interface Model {
  readonly search: string
  /** Nothing until they are read for the first time. */
  readonly items: readonly Shown[] | undefined
  readonly error: string | undefined
  /** Each reading of the shelf has a number, so that a slow one does not bring back what is gone. */
  readonly reads: number
  readonly shown: number
  /** What is being deleted. */
  readonly leaving: ReadonlySet<string>
}
export type Command =
  | { readonly _tag: 'Read'; readonly turn: number }
  | { readonly _tag: 'Save'; readonly title: string }
  | { readonly _tag: 'Remove'; readonly id: string }
interface Messages {
  readonly Opened: Plain
  readonly Searched: { readonly search: string }
  readonly Arrived: { readonly turn: number; readonly items: readonly Shown[] }
  readonly ReadFailed: { readonly turn: number; readonly error: string }
  readonly Saved: { readonly title: string }
  readonly Removed: { readonly id: string }
  /** The shelf changed. With the template that is gone, if one is. */
  readonly Changed: { readonly gone: string | undefined }
  readonly ChangeFailed: { readonly gone: string | undefined; readonly error: string }
}
export type Message = MessageOf<Messages>
const without = (all: ReadonlySet<string>, gone: string | undefined): ReadonlySet<string> =>
  new Set([...all].filter((id) => id !== gone))
const reading = (model: Model): readonly [Model, readonly Command[]] => [
  { ...model, reads: model.reads + 1 },
  [{ _tag: 'Read', turn: model.reads + 1 }],
]

export const begin = (): Model => ({
  ...{ search: '', items: undefined, error: undefined },
  ...{ reads: 0, shown: 0, leaving: new Set<string>() },
})
export const update = updating<Model, Command, Messages>({
  Opened: reading,
  Searched: (model, { search }) => [{ ...model, search }, []],
  Arrived: (model, { turn, items }) => [
    turn < model.shown ? model : { ...model, items, error: undefined, shown: turn },
    [],
  ],
  ReadFailed: (model, { turn, error }) => [turn < model.shown ? model : { ...model, error, shown: turn }, []],
  Saved: (model, { title }) => [model, title === '' ? [] : [{ _tag: 'Save', title }]],
  Removed: (model, { id }) =>
    model.leaving.has(id)
      ? [model, []]
      : [{ ...model, leaving: new Set([...model.leaving, id]) }, [{ _tag: 'Remove', id }]],
  Changed: (model, { gone }) => reading({ ...model, leaving: without(model.leaving, gone) }),
  ChangeFailed: (model, { gone, error }) => [{ ...model, error, leaving: without(model.leaving, gone) }, []],
})
