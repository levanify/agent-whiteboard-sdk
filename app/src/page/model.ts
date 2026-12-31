import { RegistryContext, useAtomValue } from '@effect/atom-react'
import { Atom } from 'effect/reactivity'
import { useContext, useState } from 'react'

// The editor has the same form in packages/react/src/controls. It is not one of the things that package offers.

/** What a message leads to: the next model, and what has to be done outside it, as data. */
export type Step<Model, Command> = readonly [model: Model, commands: readonly Command[]]
/** One of the messages in a list of names with what each of them tells. */
export type MessageOf<Messages, Name extends keyof Messages = keyof Messages> = {
  readonly [One in Name]: { readonly _tag: One } & Messages[One]
}[Name]
/** A message that tells nothing but its name. */
export type Plain = Readonly<Record<never, never>>
/** One pure function for all messages, from one for each of them. */
export function updating<Model, Command, Messages>(
  updates: {
    readonly [Name in keyof Messages]: (model: Model, message: MessageOf<Messages, Name>) => Step<Model, Command>
  },
): (model: Model, message: MessageOf<Messages>) => Step<Model, Command> {
  return <Name extends keyof Messages>(model: Model, message: MessageOf<Messages, Name>) =>
    updates[message._tag](model, message)
}
/** The state of one part of the page as one model in an atom. The second value changes it and gives what is left to do. */
export function useModel<Model, Message, Command>(
  begin: () => Model,
  update: (model: Model, message: Message) => Step<Model, Command>,
): readonly [Model, (message: Message) => readonly Command[]] {
  const registry = useContext(RegistryContext)
  const [{ atom, change }] = useState(() => {
    // An atom that nobody reads forgets what it holds. A part on the page always reads its own.
    const model = Atom.setIdleTTL(Atom.make(begin()), 60_000)
    return {
      atom: model,
      change: (message: Message): readonly Command[] =>
        registry.modify(model, (now) => {
          const [next, commands] = update(now, message)
          return [commands, next]
        }),
    }
  })
  return [useAtomValue(atom), change]
}
