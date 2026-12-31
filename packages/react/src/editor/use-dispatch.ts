import { useMemo } from 'react'
import { type Outside, running } from './editor-commands.ts'
import type { Command } from './editor-model.ts'
import type { Message } from './editor-update.ts'

/** Tells the model what happened, and does what the model asks for then. It stays the same from press to press. */
export function useDispatch(
  change: (message: Message) => readonly Command[],
  { focus, say, together, onChosen }: Outside,
): (message: Message) => void {
  return useMemo(() => {
    const run = running({ focus, say, together, onChosen })
    return (message) => {
      for (const command of change(message)) run(command)
    }
  }, [change, focus, say, together, onChosen])
}
