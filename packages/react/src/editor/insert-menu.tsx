import { type ReactNode, useId } from 'react'
import { Icon, type IconName } from '../controls/icon.tsx'
import { walkMenu } from './context-menu.tsx'
import { roomNow } from './room.ts'

interface Input {
  readonly children: ReactNode
  readonly icon: IconName
  readonly says: string
  /** Where there is little room, only the picture shows. */
  readonly isShort?: boolean
}
/** A button that opens the things that are used less often. The browser closes it on Escape or a press elsewhere. */
export function InsertMenu({ children, icon, says, isShort }: Input): ReactNode {
  const id = useId()
  return (
    <>
      <button
        type="button"
        className="ao-press"
        popoverTarget={id}
        {...(isShort === true ? { title: says, 'aria-label': says } : {})}
        onKeyDown={(event) => {
          const menu = event.currentTarget.nextElementSibling
          if (menu?.matches(':popover-open') !== true) return
          // The board would take this for itself, and then the browser would not close the menu.
          if (event.key === 'Escape') event.stopPropagation()
          if (event.key !== 'ArrowDown') return
          event.stopPropagation()
          event.preventDefault()
          menu.querySelector('button')?.focus()
        }}
      >
        <Icon name={icon} />
        {isShort === true ? null : says}
      </button>
      <div
        id={id}
        popover="auto"
        role="group"
        aria-label={says}
        className="ao-board-menu ao-board-insert"
        onBeforeToggle={(event) => {
          const { currentTarget: menu, newState } = event,
            button = menu.previousElementSibling?.getBoundingClientRect()
          if (newState !== 'open' || button === undefined) return
          const isPhone = roomNow() === 'phone'
          menu.style.left = isPhone ? '4px' : `${Math.max(4, Math.min(button.left, window.innerWidth - 300))}px`
          menu.style.right = isPhone ? '4px' : 'auto'
          // From a bar at the lower end of the screen it opens upwards.
          const isLow = button.top > window.innerHeight / 2
          menu.style.top = isLow ? 'auto' : `${button.bottom + 4}px`
          menu.style.bottom = isLow ? `${window.innerHeight - button.top + 4}px` : 'auto'
          menu.style.maxHeight = `${(isLow ? button.top : window.innerHeight - button.bottom) - 8}px`
        }}
        onKeyDown={(event) => {
          const menu = event.currentTarget
          walkMenu(event, () => menu.hidePopover())
        }}
        onClick={(event) => event.currentTarget.hidePopover()}
      >
        {children}
      </div>
    </>
  )
}
