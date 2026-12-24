import { type Item, isUsable, keepsFocus, usableIn } from '../controls/hooks/keep-focus.ts'

const canvasOf = (root: Element): HTMLElement | null => root.querySelector('.ao-board-canvas')
/** What the keys are for when nothing else has the focus: the presentation, the cell, the one thing that is chosen, or the board. */
export function homeOf(root: HTMLElement): Item | null {
  const canvas = canvasOf(root),
    [chosen, another] =
      canvas?.querySelectorAll<HTMLElement>(':is([data-frame], [data-line])[aria-pressed="true"]') ?? []
  return (
    root.querySelector<HTMLElement>('.ao-stage') ??
    root.querySelector<HTMLElement>('.ao-table-field') ??
    (another === undefined ? chosen : undefined) ??
    canvas
  )
}
/** The tools, the board, what people do together and the panel, in the order they stand on the page. */
const parts = ['.ao-board-tools:not(.ao-others-bar)', '.ao-board-canvas', '.ao-others-bar', '.ao-panel'] as const
/** Puts the focus in the next part of the editor. After the last one the browser goes on to its own parts. */
export function goToPart(canvas: HTMLElement | null, isBack: boolean): boolean {
  const root = canvas?.closest<HTMLElement>('.ao-board')
  if (root == null) return false
  const there = parts.flatMap((part) => root.querySelector<HTMLElement>(part) ?? []),
    now = there.findIndex((part) => part.contains(root.ownerDocument.activeElement)),
    part = now === -1 ? canvas : there[now + (isBack ? -1 : 1)]
  const to = part === canvas ? homeOf(root) : part && usableIn(part)[0]
  if (to == null || !isUsable(to)) return false
  to.focus()
  return true
}
/** For a page around the editor, with dialogs and lists of its own. Goes on the element that holds all of it. */
export const keepsFocusOnPage = keepsFocus((page) => {
  const editor = page.querySelector<HTMLElement>('.ao-board')
  return editor === null ? (usableIn(page)[0] ?? null) : homeOf(editor)
})
