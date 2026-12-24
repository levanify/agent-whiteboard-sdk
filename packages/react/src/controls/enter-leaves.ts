import type { KeyboardEvent } from 'react'
import { isTouchFirst } from './hooks/place.ts'

/**
 * Enter leaves a field, which saves it, and goes back to it. The field may then be drawn anew, and `keepsFocus` takes
 * care of that. A finger is done with it, and the keyboard goes away.
 */
export function enterLeaves(event: KeyboardEvent<HTMLInputElement>): void {
  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
  event.preventDefault()
  const field = event.currentTarget
  field.blur()
  if (isTouchFirst()) return
  field.focus()
  field.select()
}
