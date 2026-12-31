import { RegistryContext, useAtomValue } from '@effect/atom-react'
import { Atom } from 'effect/reactivity'
import { useContext, useState } from 'react'
import type { Step } from '../model.ts'

/**
 * The state of one part of the page as one model, in an atom of the registry around it. The second value changes it with
 * a message and gives what is left to do: the part does that itself. An atom that nobody reads forgets what it holds,
 * after a minute here, and a part on the page always reads its own. With `isKept` it lives as long as the registry.
 */
export function useModel<Model, Message, Command>(
  begin: () => Model,
  update: (model: Model, message: Message) => Step<Model, Command>,
  isKept = false,
): readonly [Model, (message: Message) => readonly Command[]] {
  const registry = useContext(RegistryContext)
  const [{ atom, change }] = useState(() => {
    const model = (isKept ? Atom.keepAlive : Atom.setIdleTTL('1 minute'))(Atom.make(begin()))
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
