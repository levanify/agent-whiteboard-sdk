import { type MessageOf, type Plain, updating } from './model.ts'

/** Work that a button starts and that takes a while. */
export interface Model {
  readonly isBusy: boolean
}
interface Messages {
  readonly Asked: { readonly work: () => Promise<unknown> }
  readonly Ended: Plain
}
export type Message = MessageOf<Messages>
export type Command = { readonly _tag: 'Start'; readonly work: () => Promise<unknown> }
export const begin = (): Model => ({ isBusy: false })
/** A second press while the first one is still at work starts nothing. */
export const update = updating<Model, Command, Messages>({
  Asked: (model, { work }) => (model.isBusy ? [model, []] : [{ isBusy: true }, [{ _tag: 'Start', work }]]),
  Ended: () => [begin(), []],
})
