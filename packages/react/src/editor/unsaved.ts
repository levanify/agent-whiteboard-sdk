import { phrase } from '../language/phrase.ts'
/** Words in a field that are not saved yet. If the field goes away with them, whoever wrote them hears of it. */
export class Unsaved {
  #text: string | undefined
  readonly #lost: (text: string, field: Element) => void
  constructor(lost: (text: string, field: Element) => void) {
    this.#lost = lost
  }
  readonly write = (text: string | undefined): void => {
    this.#text = text
  }
  /** A `ref` for what holds the field. */
  readonly watch = (node: Element | null): (() => void) | undefined => {
    if (node === null) return undefined
    return () => {
      const text = this.#text
      this.#text = undefined
      if (text !== undefined && text.trim() !== '') this.#lost(text, node)
    }
  }
}
/** Whoever is still typing would press whatever button got the focus. The panel around the field does nothing with keys. */
export function restIn(field: Element): void {
  const panel = field.closest<HTMLElement>('.ao-panel')
  if (panel === null || !field.contains(field.ownerDocument.activeElement)) return
  panel.tabIndex = -1
  panel.focus({ preventScroll: true })
}
const shortened = (text: string): string => (text.length > 300 ? `${text.slice(0, 300)}…` : text)
/** Said when a cell cannot take what somebody was writing in it. */
export const notKept = (text: string): string =>
  phrase('What you were writing in was changed or deleted, so this was not saved: “{text}”', { text: shortened(text) })
