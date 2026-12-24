import type { ReactNode } from 'react'
import { Icon, type IconName } from '../controls/icon.tsx'

function place(menu: HTMLElement): void {
  const button = menu.previousElementSibling?.getBoundingClientRect()
  if (button === undefined) return
  const isLow = button.top > window.innerHeight / 2
  menu.style.left = `${Math.max(4, Math.min(button.left, window.innerWidth - 292))}px`
  menu.style.top = isLow ? 'auto' : `${button.bottom + 4}px`
  menu.style.bottom = isLow ? `${window.innerHeight - button.top + 4}px` : 'auto'
  menu.style.maxHeight = `${(isLow ? button.top : window.innerHeight - button.bottom) - 8}px`
}
interface Input {
  readonly id: string
  readonly icon: IconName
  readonly says: string
  readonly whole: string
  readonly on?: boolean
  /** What a screen reader adds to the name, such as how many rows are hidden. */
  readonly more?: string | undefined
  readonly children: ReactNode
}
/** Opens beside its button on the bar of a table, and stays open: often several things are changed in a row. */
export function BarMenu({ id, icon, says, whole, on, more, children }: Input): ReactNode {
  return (
    <>
      <button
        type="button"
        className="ao-press"
        popoverTarget={id}
        aria-pressed={on}
        aria-label={more === undefined ? undefined : `${says}, ${more}`}
        title={more}
        onKeyDown={(event) => {
          const opened = event.currentTarget.nextElementSibling
          if (opened?.matches(':popover-open') !== true) return
          // The browser closes it. The board would also let go of the table.
          if (event.key === 'Escape') event.stopPropagation()
          if (event.key !== 'ArrowDown') return
          event.preventDefault()
          opened.querySelector<HTMLElement>('button, select, input')?.focus()
        }}
      >
        <Icon name={icon} />
        {says}
      </button>
      <div
        id={id}
        popover="auto"
        role="group"
        aria-label={whole}
        className="ao-look ao-cell-looks"
        onMouseDown={(event) => event.stopPropagation()}
        onPaste={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          // The board would take these for itself.
          event.stopPropagation()
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.currentTarget.hidePopover()
          event.currentTarget.previousElementSibling?.closest('button')?.focus()
        }}
        onBeforeToggle={(event) => {
          if (event.newState !== 'open') return
          place(event.currentTarget)
          // A press with the mouse leaves the focus on the board, which would then take Escape for itself.
          event.currentTarget.previousElementSibling?.closest('button')?.focus()
        }}
      >
        {children}
      </div>
    </>
  )
}
