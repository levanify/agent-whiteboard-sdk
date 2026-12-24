import type { Connector } from '@agent-whiteboard/engine'
import type { KeyboardEvent } from 'react'
import { type Action, actionFor } from './actions.ts'
import { moving } from './changes.ts'
import { type Picked, seatedIn } from './chosen.ts'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import { isTyping, isUndoing, isUntouched, isWriting, nudge, partKeys } from './keys.ts'
import { inOrder } from './tree.ts'

interface Input extends Pick<Controls, 'can' | 'send'> {
  /** The ID of the canvas element. */
  readonly canvas: string
  readonly actions: readonly Action[]
  readonly frames: readonly WorldFrame[]
  readonly edges: readonly Connector[]
  /** The only thing that is chosen. */
  readonly one: string | undefined
  readonly changeable: Picked
  /** Something is being dragged. */
  readonly isBusy: boolean
  readonly presenting: boolean
  readonly goTo: (thing: WorldFrame | Connector) => void
  /** Goes from the board to its tools or its panel. Says whether there was another part to go to. */
  readonly goToPart: (isBack: boolean) => boolean
  /** Leaves what goes on: a drag, a presentation, a tool or the choice. */
  readonly escape: (isOnCanvas: boolean) => void
  readonly holdSpace: () => void
  /** Puts what is about to be placed in the middle. Not there without such a tool. */
  readonly placeInMiddle: (() => void) | undefined
}

/** What a key does on the board. */
export const pressing = (board: Input) => (event: KeyboardEvent<HTMLElement>) => {
  const { canvas, actions, changeable, can, send } = board,
    { key, target } = event
  if (key === partKeys && !event.ctrlKey && !event.metaKey && !event.altKey) {
    if (!board.presenting && board.goToPart(event.shiftKey)) event.preventDefault()
    return
  }
  if (!(target instanceof HTMLElement || target instanceof SVGElement)) return
  // Undo and the like go through from a list or a tick box, which have no use for them.
  if (
    (isWriting(target) && !(isUndoing(event) && isUntouched(target))) ||
    (isTyping(target) && !event.ctrlKey && !event.metaKey)
  )
    return
  const isOnCanvas = target.id === canvas || (target.dataset['frame'] ?? target.dataset['line']) !== undefined
  if (key === 'Escape') board.escape(isOnCanvas)
  else if (key === ' ' && isOnCanvas) board.holdSpace()
  else if (board.presenting || board.isBusy) return
  else if (key === 'Enter' && isOnCanvas && !event.ctrlKey && !event.metaKey && board.placeInMiddle !== undefined)
    board.placeInMiddle()
  else if (key === 'Tab' && isOnCanvas && !event.altKey && !event.ctrlKey && !event.metaKey) {
    // Goes to the next one as the board is read, with the lines after all frames, also if it is out of sight.
    // After the last one the focus leaves the board.
    const things = [...inOrder(board.frames), ...board.edges],
      from = things.findIndex((thing) => thing.id === board.one),
      next = from === -1 ? (event.shiftKey ? undefined : things[0]) : things[from + (event.shiftKey ? -1 : 1)]
    if (next === undefined) return
    board.goTo(next)
    // These press the button that has the focus, wherever it is.
  } else if ((key === 'Enter' || key === ' ') && !isOnCanvas && !event.ctrlKey && !event.metaKey) return
  else {
    const by = event.ctrlKey || event.metaKey || event.altKey ? undefined : nudge(event),
      count = changeable.roots.length + changeable.lines.length,
      action = actionFor(actions, event)
    // An arrow key takes a card to another place in its kanban.
    if (by !== undefined && action === undefined && count > 0 && can('moveFrame')) {
      const seated = seatedIn(board.frames),
        edits = moving({ ...changeable, roots: changeable.roots.filter(({ id }) => !seated.has(id)) }, by)
      if (edits.length > 0) send(edits, count === 1 ? 'Move frame' : 'Move frames')
    } else if (action === undefined) return
    else if (
      action.off !== true &&
      !(event.repeat && (action.part === 'Tools' || action.part === 'Connect' || action.id === 'duplicate'))
    )
      action.run()
  }
  event.preventDefault()
}
