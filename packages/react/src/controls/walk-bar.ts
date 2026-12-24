import type { KeyboardEvent } from 'react'
import { usableIn } from './hooks/keep-focus.ts'

/** Which of a row of things the key goes to, or nothing for any other key. */
export function walked(key: string, now: number, count: number): number | undefined {
  if (count === 0) return undefined
  if (key === 'ArrowRight') return (now + 1) % count
  if (key === 'ArrowLeft') return (now + count - 1) % count
  return key === 'Home' ? 0 : key === 'End' ? count - 1 : undefined
}
/**
 * The arrow keys go along a toolbar or tabs. Only while a button there has the focus from the keyboard: after a press
 * with the mouse the arrow keys still move what is chosen on the board.
 */
export function walkBar(event: KeyboardEvent<HTMLElement>): void {
  const { currentTarget: bar, target, key } = event
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  if (!(target instanceof HTMLButtonElement) || !target.matches(':focus-visible')) return
  // A form or a menu that opened from the bar has its own keys.
  if (target.closest('form, [popover], .ao-shapes-all, [role="toolbar"], [role="tablist"]') !== bar) return
  const items = usableIn(bar).filter(
      (item) => item instanceof HTMLButtonElement && item.closest('form, [popover], .ao-shapes-all') === null,
    ),
    to = items[walked(key, items.indexOf(target), items.length) ?? -1]
  if (to === undefined) return
  event.preventDefault()
  event.stopPropagation()
  to.focus()
}
