import { isApple } from '../controls/hooks/place.ts'
import { keyName } from '../language/phrase.ts'

/** Such as "V", "Mod+Shift+G" or "Mod+]". Mod is Cmd on a Mac and Ctrl elsewhere. */
export type Keys = string
interface Pressed {
  readonly key: string
  readonly code: string
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly altKey: boolean
  readonly shiftKey: boolean
}
const onKey: Readonly<Record<string, string>> = {
  ...{ BracketLeft: '[', BracketRight: ']', Equal: '=', Minus: '-' },
  ...{ Period: '.', Comma: ',' },
}
/** The key as it is printed on an English keyboard, for keyboards and modifiers that give another letter. */
const printed = (code: string): string => onKey[code] ?? /^(?:Key|Digit)(.)$/.exec(code)?.[1]?.toLowerCase() ?? ''

export function isPressed(keys: Keys, event: Pressed): boolean {
  const parts = keys.replace(/\+\+$/, '+plus').split('+'),
    last = parts.at(-1)?.toLowerCase() ?? '',
    key = last === 'plus' ? '+' : last
  if (parts.includes('Mod') !== (event.ctrlKey || event.metaKey) || parts.includes('Alt') !== event.altKey) return false
  const typed = event.key.toLowerCase()
  // Some signs need Shift to be typed at all.
  if (typed === key) return parts.includes('Shift') === event.shiftKey || /^[^a-z0-9]$/.test(key)
  return !/^[a-z0-9]$/.test(typed) && printed(event.code) === key && parts.includes('Shift') === event.shiftKey
}

const arrows: Readonly<Record<string, string>> = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' }
const apple: Readonly<Record<string, string>> = { Mod: '⌘', Shift: '⇧', Alt: '⌥', Delete: '⌫', Enter: '↩', ...arrows }
const others: Readonly<Record<string, string>> = { Mod: 'Ctrl', Escape: 'Esc', ...arrows }
export function shownKeys(keys: Keys): string {
  const parts = keys.replace(/\+\+$/, '+＋').split('+')
  return isApple()
    ? parts.map((part) => apple[part] ?? keyName(part)).join(' ')
    : parts.map((part) => keyName(others[part] ?? part)).join('+')
}

/** In the way that browsers tell them to a screen reader. */
export const spokenKeys = (keys: Keys): string => keys.replace('Mod', isApple() ? 'Meta' : 'Control')

/** Works on the whole page, so the page has to know it as well. */
export const findKeys: Keys = 'Mod+F'
/** Goes from the board to its tools and its panel, as it goes from part to part in other programs. */
export const partKeys: Keys = 'F6'
/** Words are being written here, and all keys are for them. */
export const isWriting = (target: Element): boolean =>
  target.closest(
    'textarea, [contenteditable="true"], dialog, input:not([type="checkbox"], [type="radio"], [type="range"], [type="color"])',
  ) !== null
export const isTyping = (target: EventTarget): boolean =>
  target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"], dialog') !== null
/** Nothing has been written yet in this field of the panel, so undo there is for the board. */
export const isUntouched = (target: EventTarget): boolean =>
  target instanceof HTMLInputElement && target.dataset['was'] === target.value
const undoing: readonly Keys[] = ['Mod+Z', 'Mod+Shift+Z', 'Mod+Y']
export const isUndoing = (event: Pressed): boolean => undoing.some((keys) => isPressed(keys, event))
const ways: Readonly<Record<string, { readonly x: number; readonly y: number }>> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
}
export function nudge({ key, shiftKey }: Pick<Pressed, 'key' | 'shiftKey'>) {
  const way = ways[key],
    by = shiftKey ? 20 : 2
  return way === undefined ? undefined : { x: way.x * by, y: way.y * by }
}

/**
 * What a key does while something is written on the board. Enter and Escape both keep the words, for undo can take
 * them back. In code Enter and Tab write, and Ctrl or Cmd with Enter keeps it. A phone has no Shift and Enter.
 */
export function writingKey(
  { key, shiftKey, ctrlKey, metaKey }: Pick<Pressed, 'key' | 'shiftKey' | 'ctrlKey' | 'metaKey'>,
  { isCode, touches } = { isCode: false, touches: false },
): 'keep' | 'line' | 'tab' | undefined {
  if (key === 'Escape') return 'keep'
  if (key === 'Tab') return isCode && !shiftKey ? 'tab' : undefined
  if (key !== 'Enter') return undefined
  return shiftKey || touches || (isCode && !ctrlKey && !metaKey) ? 'line' : 'keep'
}
