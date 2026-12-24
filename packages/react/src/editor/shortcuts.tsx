import { type ReactNode, useState } from 'react'
import { Press } from '../controls/press.tsx'
import { nameIn, perLanguage, phrase } from '../language/phrase.ts'
import type { Action } from './actions.ts'
import { shownKeys } from './keys.ts'

/** What no single key does, and so is not in the list of actions. */
const gestures: readonly (readonly [string, readonly string[]])[] = perLanguage(() => [
  [phrase('Move the board'), ['Space', phrase('and drag')]],
  [phrase('Zoom'), ['Mod', phrase('and scroll')]],
  [phrase('Put what you picked on the board'), [phrase('Click'), phrase('or drag its size')]],
  [phrase('Put it in the middle'), ['Enter']],
  [phrase('Add to the selection'), ['Shift', phrase('and click')]],
  [phrase('Move in a straight line, keep the shape while resizing, or draw with equal sides'), ['Shift']],
  [phrase('Drag a copy, or resize and draw from the middle'), ['Alt']],
  [phrase('Move without snapping'), ['Mod']],
  [phrase('Move the selection'), [phrase('Arrow keys'), phrase('with Shift further')]],
  [phrase('Stop writing on the board, and keep the words'), ['Enter', 'Escape']],
  [phrase('Go from frame to frame, then from line to line'), ['Tab']],
  [phrase('Go between the tools, the board and the panel'), ['F6']],
])
const inside: typeof gestures = perLanguage(() => [
  [phrase('Go into a chosen table, or write in the cell'), ['Enter']],
  [phrase('Go to the next cell, and from the last one to a new row'), ['Tab']],
  [phrase('Choose more cells'), ['Shift', phrase('and arrow keys')]],
  [phrase('Make cells bold'), ['Mod+B']],
  [phrase('Make cells italic or underlined'), ['Mod+I', phrase('or'), 'Mod+U']],
  [phrase('Go from the cell to the bar of the table'), ['Alt+F10']],
  [phrase('Empty the cells'), ['Delete']],
  [phrase('Leave the cell, then the table'), ['Escape']],
  [phrase('Move a chosen card or kanban column'), [phrase('Arrow keys')]],
  [phrase('Add a branch after a chosen branch of a mind map'), ['Enter']],
  [phrase('Add a branch under it'), ['Tab']],
  [phrase('Change its label'), ['F2']],
  [phrase('Go to the next branch, or move it there'), [phrase('Arrow keys'), phrase('with Shift')]],
])
const fingers: typeof gestures = perLanguage(() => [
  [phrase('Move the board'), [phrase('One finger')]],
  [phrase('Zoom'), [phrase('Two fingers')]],
  [phrase('Write, or add a note on the empty board'), [phrase('Tap twice')]],
  [phrase('Put what you picked on the board'), [phrase('Tap'), phrase('or drag its size')]],
  [phrase('Open the menu'), [phrase('Hold')]],
  [phrase('See what a button does'), [phrase('Hold it')]],
  [phrase('Draw'), [phrase('Pen')]],
])
export function Shortcuts({
  actions,
  touches,
  close,
}: {
  readonly actions: readonly Action[]
  /** Whether the person uses fingers, who then reads about them first. */
  readonly touches: boolean
  readonly close: () => void
}): ReactNode {
  const [open] = useState(() => (dialog: HTMLDialogElement | null) => {
    if (dialog === null || dialog.open) return
    dialog.showModal()
    // The only button in it is at the end, and gets the focus.
    dialog.scrollTop = 0
  })
  const row = (says: string, keys: readonly string[]) => (
    <div key={says}>
      <dt>{says}</dt>
      <dd>
        {keys.map((key) => (
          <kbd key={key}>{shownKeys(key)}</kbd>
        ))}
      </dd>
    </div>
  )
  const byTouch = (
    <section>
      <h3>{phrase('Fingers and pens')}</h3>
      <dl>{fingers.map(([says, how]) => row(says, how))}</dl>
    </section>
  )
  return (
    <dialog
      ref={open}
      className="ao-question ao-board-shortcuts"
      aria-label={phrase('Keyboard shortcuts')}
      onClose={close}
    >
      <h2>{phrase('Keyboard shortcuts')}</h2>
      <div className="ao-board-shortcut-parts">
        {touches ? byTouch : null}
        {(['Tools', 'Edit', 'Arrange', 'Connect', 'View'] as const).map((part) => (
          <section key={part}>
            <h3>{nameIn(part)}</h3>
            <dl>
              {actions
                .filter((action) => action.part === part && action.keys !== undefined)
                .map((action) => row(action.says, action.keys ?? []))}
            </dl>
          </section>
        ))}
        <section>
          <h3>{phrase('Tables and cards')}</h3>
          <dl>{inside.map(([says, keys]) => row(says, keys))}</dl>
        </section>
        <section>
          <h3>{phrase('Mouse and more')}</h3>
          <dl>{gestures.map(([says, keys]) => row(says, keys))}</dl>
        </section>
        {touches ? null : byTouch}
      </div>
      <div className="ao-question-buttons">
        <Press says={phrase('Close')} look="plain" onPress={close} />
      </div>
    </dialog>
  )
}
