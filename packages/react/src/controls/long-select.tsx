import { type ReactNode, useState } from 'react'

interface Input<Item> {
  readonly label: string
  readonly value: string
  readonly choices: readonly Item[]
  /** What it says when none of them is chosen. Without it one always is. */
  readonly none?: string | undefined
  readonly says: (item: Item) => string
  readonly off?: (item: Item) => boolean
  readonly disabled: boolean
  readonly change: (value: string) => void
}
/**
 * A list to choose from that can have thousands of entries, such as all frames of a board. Only the chosen one is on
 * the page until somebody goes to the list, or each press on the board would put all of them on it.
 */
export function LongSelect<Item extends { readonly id: string }>(props: Input<Item>): ReactNode {
  const { label, value, choices, none, says, off, disabled, change } = props
  const [isOpen, setOpen] = useState(false)
  const open = () => setOpen(true)
  return (
    <select
      className="ao-input"
      aria-label={label}
      disabled={disabled}
      value={value}
      // Before the browser opens the list, by the mouse or by a key.
      onPointerDown={open}
      onFocus={open}
      onBlur={() => setOpen(false)}
      onChange={(event) => change(event.currentTarget.value)}
    >
      {none === undefined ? null : <option value="">{none}</option>}
      {(isOpen ? choices : choices.filter((item) => item.id === value)).map((item) => (
        <option key={item.id} value={item.id} disabled={off?.(item)}>
          {says(item)}
        </option>
      ))}
    </select>
  )
}
