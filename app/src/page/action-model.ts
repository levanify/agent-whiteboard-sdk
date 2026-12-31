import { type MessageOf, type Plain, updating } from '@agent-whiteboard/react'

/** One thing that a page asks the server for, and what went wrong with the last one. */
export interface Model {
  readonly busy: boolean
  readonly error: string | undefined
}
type Work = () => Promise<unknown>
export type Command = { readonly _tag: 'Run'; readonly work: Work }
interface Messages {
  readonly Asked: { readonly work: Work }
  readonly Done: Plain
  readonly Failed: { readonly error: string }
}
export type Message = MessageOf<Messages>
export const begin = (): Model => ({ busy: false, error: undefined })
/** A second click while the first one is still at work asks for nothing. */
export const update = updating<Model, Command, Messages>({
  Asked: (model, { work }) => (model.busy ? [model, []] : [{ busy: true, error: undefined }, [{ _tag: 'Run', work }]]),
  Done: () => [begin(), []],
  Failed: (_model, { error }) => [{ busy: false, error }, []],
})
