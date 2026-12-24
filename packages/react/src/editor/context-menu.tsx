import { type KeyboardEvent, type ReactNode, useState } from 'react'
import { phrase } from '../language/phrase.ts'
import { type Action, type ActionId, pick } from './actions.ts'
import type { Point } from './chosen.ts'
import { shownKeys } from './keys.ts'
import { layoutIds } from './lay-out.tsx'
import { sectionIds } from './sections.tsx'

const parts: readonly (readonly ActionId[])[] = [
  ['oneMore', 'moveUp', 'moveDown', 'moveLeft', 'moveRight'],
  ['rowAbove', 'rowBelow', 'columnLeft', 'columnRight', 'deleteRows', 'deleteColumns'],
  ['mergeCells', 'unmergeCells', 'sortUp', 'sortDown', 'names', 'chart'],
  ['cut', 'copy', 'paste', 'duplicate', 'chooseMore'],
  ['copyStyle', 'pasteStyle', 'copyLink'],
  ['comment'],
  ['addLabel', 'turnLine'],
  ['crop'],
  ['toNote', 'toBox', 'toText', 'toCard'],
  ['group', 'ungroup', 'lock', 'hide'],
  sectionIds,
  ['front', 'forward', 'backward', 'back'],
  ['flipX', 'flipY'],
  layoutIds,
  ['selectAll', 'fit', 'zoomToSelection'],
  ['delete'],
  ['find', 'templates', 'outline', 'map', 'present'],
]
const always: ReadonlySet<ActionId> = new Set(['paste', 'comment', 'selectAll', 'fit']),
  aboutBoard: ReadonlySet<ActionId> = new Set(['find', 'templates', 'themes', 'outline', 'map', 'present'])

/** The arrow keys go from button to button. */
export function walkMenu(event: KeyboardEvent<HTMLElement>, close: () => void): void {
  event.stopPropagation()
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled)')],
    now = items.findIndex((item) => item === document.activeElement)
  const next =
    event.key === 'ArrowDown'
      ? now + 1
      : event.key === 'ArrowUp'
        ? now - 1
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? -1
            : undefined
  if (event.key === 'Tab') close()
  if (next === undefined && event.key !== 'Tab') return
  event.preventDefault()
  if (next !== undefined) items.at(next % items.length)?.focus()
}

/** Where it opens. A finger that was held for it is still down, and lifting it must not close the menu. */
export interface MenuPlace extends Point {
  readonly isHeld?: boolean
}
interface Input {
  readonly at: MenuPlace
  readonly actions: readonly Action[]
  readonly hasChosen: boolean
  readonly close: () => void
}
export function ContextMenu({ at, actions, hasChosen, close }: Input): ReactNode {
  // A popover closes by itself on Escape and on a press beside it.
  const [open] = useState(() => (menu: HTMLDivElement | null) => {
    if (menu === null) return undefined
    menu.showPopover()
    const { width, height } = menu.getBoundingClientRect()
    menu.style.left = `${Math.max(4, Math.min(at.x, window.innerWidth - width - 4))}px`
    menu.style.top = `${Math.max(4, Math.min(at.y, window.innerHeight - height - 4))}px`
    menu.querySelector<HTMLElement>('button')?.focus()
    if (at.isHeld !== true) return undefined
    const page = menu.ownerDocument
    const press = (event: Event) => {
      if (!(event.target instanceof Node && menu.contains(event.target))) close()
    }
    page.addEventListener('pointerdown', press, { capture: true })
    return () => page.removeEventListener('pointerdown', press, { capture: true })
  })
  const shown = parts
    .map((ids) =>
      pick(actions, ...ids).filter(
        ({ id, off }) => off !== true && (always.has(id) || layoutIds.includes(id) || aboutBoard.has(id) !== hasChosen),
      ),
    )
    .filter((part) => part.length > 0)
  return (
    <div
      ref={open}
      popover={at.isHeld === true ? 'manual' : 'auto'}
      role="menu"
      aria-label={phrase('Selection')}
      className="ao-board-menu"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && at.isHeld === true) close()
        walkMenu(event, close)
      }}
      onToggle={(event) => {
        if (event.newState === 'closed') close()
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      {shown.map((part, i) => (
        <div key={i} role="group">
          {part.map((action) => (
            <button
              key={action.id}
              type="button"
              role="menuitem"
              onClick={() => {
                close()
                action.run()
              }}
            >
              {action.says}
              {action.keys?.[0] === undefined ? null : <kbd>{shownKeys(action.keys[0])}</kbd>}
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}
