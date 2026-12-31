import { type MessageOf, type Plain, updating } from '../controls/model.ts'

/** A vote that an editor is still putting together. */
export interface VoteSetup {
  readonly frames: readonly string[]
  readonly each: number
}
/** What somebody has open in the bar for working together. */
export interface Model {
  readonly open: 'react' | 'timer' | undefined
  readonly setup: VoteSetup | undefined
}
export type Command =
  { readonly _tag: 'StartTimer'; readonly seconds: number } | ({ readonly _tag: 'StartVote' } & VoteSetup)
interface Messages {
  readonly ListTurned: { readonly list: 'react' | 'timer' }
  readonly ListClosed: Plain
  readonly TimerSet: { readonly seconds: number }
  /** With the frames that are chosen now. */
  readonly SetupTurned: { readonly frames: readonly string[] }
  readonly SetupLeft: Plain
  readonly FramesTicked: { readonly frames: readonly string[] }
  readonly FrameTurned: { readonly id: string }
  readonly VotesWritten: { readonly each: number }
  readonly VoteReady: Plain
}
export type Message = MessageOf<Messages>
const mostFrames = 200,
  mostVotes = 20
const changed = (model: Model, change: (setup: VoteSetup) => Partial<VoteSetup>): readonly [Model, readonly []] => [
  model.setup === undefined ? model : { ...model, setup: { ...model.setup, ...change(model.setup) } },
  [],
]

export const begin = (): Model => ({ open: undefined, setup: undefined })
export const update = updating<Model, Command, Messages>({
  ListTurned: (model, { list }) => [{ ...model, open: model.open === list ? undefined : list }, []],
  ListClosed: (model) => [{ ...model, open: undefined }, []],
  // A second press on a button that is closing its list starts no second timer.
  TimerSet: (model, { seconds }) =>
    model.open === 'timer' ? [{ ...model, open: undefined }, [{ _tag: 'StartTimer', seconds }]] : [model, []],
  SetupTurned: (model, { frames }) => [
    { ...model, setup: model.setup === undefined ? { each: 3, frames } : undefined },
    [],
  ],
  SetupLeft: (model) => [{ ...model, setup: undefined }, []],
  FramesTicked: (model, { frames }) => changed(model, () => ({ frames: frames.slice(0, mostFrames) })),
  FrameTurned: (model, { id }) =>
    changed(model, ({ frames }) => ({
      frames: frames.includes(id) ? frames.filter((one) => one !== id) : [...frames, id].slice(0, mostFrames),
    })),
  VotesWritten: (model, { each }) =>
    changed(model, () => ({ each: Math.max(1, Math.min(mostVotes, Math.round(each || 1))) })),
  VoteReady: (model) =>
    model.setup === undefined || model.setup.frames.length === 0
      ? [model, []]
      : [{ ...model, setup: undefined }, [{ _tag: 'StartVote', ...model.setup }]],
})
