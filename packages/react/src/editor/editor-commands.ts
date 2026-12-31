import type { Herald } from '../controls/herald.ts'
import type { Together } from '../together.ts'
import type { Chosen } from './chosen.ts'
import type { Command } from './editor-model.ts'
import { mapMemory } from './minimap.tsx'

/** Gives the focus to something in the editor around the canvas with this ID. */
export function focusing(canvas: string) {
  const onCanvas = (): void => document.getElementById(canvas)?.focus({ preventScroll: true }),
    on = (which: string): void =>
      void requestAnimationFrame(() =>
        document
          .getElementById(canvas)
          ?.closest('.ao-board')
          ?.querySelector<HTMLElement>(which)
          ?.focus({ preventScroll: true }),
      )
  return {
    onCanvas,
    /** Once it is there. */
    on,
    /** Puts the keys on what was just added. In the panel they stay, as one goes on there. */
    onAdded: (added: Chosen): void => {
      const [id, another] = added
      if (document.activeElement?.closest('.ao-panel') != null) return
      on(id === undefined || another !== undefined ? '.ao-board-canvas' : `[data-frame="${id}"], [data-line="${id}"]`)
    },
  }
}
export interface Outside {
  readonly focus: ReturnType<typeof focusing>
  readonly say: Herald['say']
  readonly together: Together | undefined
  readonly onChosen: ((ids: readonly string[]) => void) | undefined
}
/** Does what the model of the editor asks for. Nothing else that comes from the model reaches the page. */
export function running({ focus, say, together, onChosen }: Outside) {
  return (command: Command): void => {
    switch (command._tag) {
      case 'Say':
        say(command.words, command.topic)
        break
      case 'TellChosen':
        onChosen?.([...command.ids])
        break
      case 'Focus':
        focus.on(command.on)
        break
      case 'FocusCanvas':
        focus.onCanvas()
        break
      case 'FocusFind':
        document.getElementById('ao-find')?.focus()
        break
      case 'KeepMap':
        mapMemory.keep(command.shows)
        break
      case 'StopFollowing':
        together?.stopFollowing()
        break
    }
  }
}
