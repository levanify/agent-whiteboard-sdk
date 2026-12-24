import { Lifetime } from './lifetime.ts'
import { isTouchFirst } from './place.ts'

/** A frame is a button, and a line is drawn. Both can have the focus. */
export type Item = Element & HTMLOrSVGElement
const focusable = 'button, a[href], input, select, textarea, summary, [tabindex], [contenteditable="true"]'
/** These open and close. With one of them gone, the focus goes back to what opened it. */
const opening = 'dialog, [popover], search, .ao-board-float, .ao-shapes-all, .ao-others-more, .ao-together-card'
/** These stay, while what is in them changes. */
const staying = '.ao-panel, .ao-stage, [role="toolbar"], header, main'

const written = 'textarea, input:not([type="checkbox"], [type="radio"], [type="color"], [type="range"])'

const isItem = (thing: unknown): thing is Item => thing instanceof HTMLElement || thing instanceof SVGElement
/** Whether a person could put the focus on it now. */
export const isUsable = (item: Item): boolean =>
  item.isConnected && !item.matches(':disabled') && item.closest('[inert]') === null && item.checkVisibility()
export const usableIn = (part: Element): readonly Item[] =>
  [...part.querySelectorAll<HTMLElement>(focusable)].filter(isUsable)

/** Something that had the focus. */
export interface Held<Thing> {
  readonly item: Thing
  /** What took its place in the same part of the page. Nothing once that part is gone. */
  readonly instead: () => Thing | undefined
}
/** Where the focus goes when what had it is taken away. The last one of the trail had it last. */
export function next<Thing>(trail: readonly Held<Thing>[], isThere: (item: Thing) => boolean): Thing | undefined {
  for (const { item, instead } of trail.toReversed()) {
    const to = isThere(item) ? item : instead()
    if (to !== undefined) return to
  }
  return undefined
}
/**
 * What stands where something stood in a row of things: the same thing drawn anew, or else the next one that is still
 * there, or else the last.
 */
export function standIn<Thing>(
  item: Thing,
  before: readonly Thing[],
  nameOf: (thing: Thing) => string,
): (now: readonly Thing[]) => Thing | undefined {
  const name = nameOf(item),
    isOnly = before.filter((one) => nameOf(one) === name).length === 1,
    after = before.slice(before.indexOf(item) + 1)
  return (now) =>
    (isOnly ? now.find((one) => nameOf(one) === name) : undefined) ??
    now.find((one) => after.includes(one)) ??
    now.at(-1)
}
const nameOf = (item: Item): string => item.getAttribute('aria-label') ?? item.textContent ?? ''
/** The same in the part of the page around it. */
function insteadOf(item: Item): () => Item | undefined {
  const isField = item.matches(written),
    opened = item.closest(opening),
    around = [item.closest('form'), opened, opened === null ? item.closest(staying) : null]
      .filter((part) => part !== null)
      .map((part) => ({ part, find: standIn(item, usableIn(part), nameOf) }))
  return () => {
    for (const { part, find } of around) {
      if (!isItem(part) || !isUsable(part)) continue
      const all = usableIn(part),
        presses = all.filter((one) => !one.matches(written)),
        // What was written in a field is drawn anew in it, and one stays there. On a button in its place the next Enter
        // would press that. A finger is done with the field, and would only get the keyboard back.
        isAnew = isField && all.some((one) => nameOf(one) === nameOf(item)) && !isTouchFirst(),
        // Otherwise keys are for the board again, so only a form that is still open gives the focus to a field.
        to = find(isAnew || part.matches('form') || presses.length === 0 ? all : presses)
      if (to !== undefined) return to
    }
    return undefined
  }
}

function give(to: Item | null, from: Item): void {
  to?.focus({ preventScroll: true })
  // The next number that is typed replaces this one.
  if (from.matches(written) && to?.matches(written) === true) (to as HTMLInputElement).select()
}
const remembered = 8
/**
 * The one owner of the focus when something goes away. Without it the browser gives the focus to nobody, and then the
 * next key, such as undo, reaches nothing. `home` takes it for what no part of the page has a place for, such as a
 * deleted frame.
 */
export const keepsFocus = (home: (root: HTMLElement) => Item | null) => (root: HTMLElement | null) => {
  if (root === null) return undefined
  const life = new Lifetime(),
    page = root.ownerDocument
  let trail: readonly Held<Item>[] = [],
    onItsWayTo: Item | undefined
  const leaves = ({ relatedTarget }: FocusEvent): void => {
    onItsWayTo = isItem(relatedTarget) ? relatedTarget : undefined
  }
  const hears = ({ target }: FocusEvent): void => {
    onItsWayTo = undefined
    if (!isItem(target)) return
    const isInPart = target.closest(`${opening}, ${staying}`) !== null,
      held = { item: target, instead: isInPart ? insteadOf(target) : () => home(root) ?? undefined }
    trail = [...trail.filter((one) => one.item !== target), held].slice(-remembered)
  }
  const looks = (): void => {
    const now = page.activeElement
    if (now !== null && now !== page.body && !now.matches(':disabled')) return
    // Text that is left goes away before the browser has given the focus to what was pressed.
    if (onItsWayTo !== undefined && isUsable(onItsWayTo)) return
    const last = trail.at(-1)
    // A press on nothing also takes the focus away, but then what had it is still there.
    if (last !== undefined && !isUsable(last.item)) give(next(trail, isUsable) ?? home(root), last.item)
  }
  life.listen<HTMLElementEventMap, 'focusout'>(root, 'focusout', leaves, { capture: true })
  life.listen<HTMLElementEventMap, 'focusin'>(root, 'focusin', hears)
  const watch = new MutationObserver(looks)
  watch.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] })
  life.until(() => watch.disconnect())
  return life.close
}
