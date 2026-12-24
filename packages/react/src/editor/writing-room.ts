import type { Lifetime } from '../controls/hooks/lifetime.ts'
import type { Box } from './chosen.ts'
import { isTyping } from './keys.ts'
import type { Camera, Size } from './sight.ts'

/** The upper and the lower end of something on the screen, in pixels. */
export interface Span {
  readonly top: number
  readonly bottom: number
}
const margin = 12,
  leastRoom = 160
/** How far what is written has to go down to be in sight, or up if that is negative. Its first line comes first. */
export function shiftInto(field: Span, room: Span): number {
  const top = room.top + margin,
    bottom = room.bottom - margin
  if (field.top >= top && field.bottom <= bottom) return 0
  if (field.bottom - field.top > bottom - top) return top - field.top
  return field.top < top ? top - field.top : bottom - field.bottom
}
/** Where to look from to write with a finger: letters that can be read, and room for the keyboard below them. */
export function lookToWrite(box: Box, letters: number, size: Size, zoom: number): Camera {
  const readable = Math.max(zoom, 16 / letters),
    next = Math.max(1 / 64, Math.min(64, readable, Math.max(zoom, (size.width - 24) / box.width)))
  return {
    center: { x: box.x + box.width / 2, y: box.y + box.height / 2 + size.height / 5 / next },
    zoom: next,
  }
}
/** How much of the page a keyboard covers from below, in pixels. */
export function coveredBy(
  seen: Pick<VisualViewport, 'scale' | 'offsetTop' | 'height'>,
  page: { readonly height: number; readonly writes: boolean },
): number {
  // A page that is zoomed in shows less too. After a turn of the phone the old height can stay, with no keyboard there.
  if (!page.writes || Math.abs(seen.scale - 1) >= 0.01) return 0
  return Math.max(0, Math.round(page.height - seen.offsetTop - seen.height))
}
/**
 * The keyboard of a phone covers the lower part of the page without telling the page. This moves the board until what is
 * written shows above it, and tells the styles how much is covered, as `--covered`. Where hardly anything stays in
 * sight, the board gets `data-short`.
 */
export function watchKeyboard(canvas: HTMLElement, life: Lifetime, moveBy: (down: number) => void): void {
  const seen = window.visualViewport,
    board = canvas.closest<HTMLElement>('.ao-board')
  if (seen === null || board === null) return
  const look = () => {
    const field = document.activeElement,
      writes = field !== null && isTyping(field),
      covered = coveredBy(seen, { height: window.innerHeight, writes })
    board.style.setProperty('--covered', `${covered}px`)
    // A phone on its side leaves about one line above the keyboard, and that line is for the words.
    const isShort = covered >= 80 && seen.height < leastRoom
    board.toggleAttribute('data-short', isShort)
    board.style.setProperty('--seen', `${Math.round(seen.height)}px`)
    board.style.setProperty('--seen-top', `${Math.round(seen.offsetTop)}px`)
    if (covered < 80 || isShort || !writes || !canvas.contains(field)) return
    if (field.closest('[role="toolbar"]') !== null) return
    const { top, bottom } = canvas.getBoundingClientRect(),
      bar = board.querySelector('.ao-board-write-bar, .ao-table-tools')?.getBoundingClientRect().height ?? 0
    const down = shiftInto(field.getBoundingClientRect(), {
      top: Math.max(top, seen.offsetTop),
      bottom: Math.min(bottom, seen.offsetTop + seen.height - bar),
    })
    if (Math.abs(down) >= 1) moveBy(down)
  }
  life.listen<VisualViewportEventMap, 'resize'>(seen, 'resize', look)
  life.listen<VisualViewportEventMap, 'scroll'>(seen, 'scroll', look)
  // The next field is written with the keyboard already there.
  life.listen<DocumentEventMap, 'focusin'>(document, 'focusin', () => life.frame(look))
  life.listen<DocumentEventMap, 'focusout'>(document, 'focusout', () => life.frame(look))
  life.listen<HTMLElementEventMap, 'input'>(canvas, 'input', look)
}
