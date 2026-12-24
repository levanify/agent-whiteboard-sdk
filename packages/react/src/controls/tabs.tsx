import type { KeyboardEvent, ReactNode } from 'react'
import { walkBar } from './walk-bar.ts'

interface Input<Name extends string> {
  readonly says: string
  /** The ID of the element that shows what belongs to the tab. Its tabs are called after it. */
  readonly panel: string
  readonly tabs: readonly (readonly [Name, string])[]
  readonly on: Name
  readonly show: (name: Name) => void
}
/** Tabs with one place in the order of the Tab key. The arrow keys go from one to the next and show it. */
export function Tabs<Name extends string>({ says, panel, tabs, on, show }: Input<Name>): ReactNode {
  const press = (event: KeyboardEvent<HTMLElement>) => {
    walkBar(event)
    if (event.isDefaultPrevented() && document.activeElement instanceof HTMLButtonElement)
      document.activeElement.click()
  }
  return (
    <div className="ao-sides" role="tablist" aria-label={says} onKeyDown={press}>
      {tabs.map(([name, words]) => (
        <button
          key={name}
          id={`${panel}-${name}`}
          type="button"
          role="tab"
          className="ao-press"
          aria-selected={name === on}
          aria-controls={panel}
          tabIndex={name === on ? 0 : -1}
          onClick={() => show(name)}
        >
          {words}
        </button>
      ))}
    </div>
  )
}
