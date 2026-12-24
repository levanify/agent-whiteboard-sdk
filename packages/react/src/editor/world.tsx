import { isRefusal, type Region, type Viewport } from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'

/** Where the middle of the board is on the screen. What stands on the board in its own units is moved and zoomed by it. */
export function placeOfZero(viewport: Viewport) {
  const zero = viewport.project({ space: 'world', x: 0, y: 0 })
  return isRefusal(zero) ? undefined : { x: zero.x, y: zero.y, zoom: viewport.camera.zoom }
}
/**
 * Puts something of the size of the screen at a place on it, on whole pixels so that it stays sharp. The browser does
 * not lay out the page again for it, as it would for `left` and `top`, and that takes long with thousands of frames.
 */
export const movedTo = ({ x, y }: { readonly x: number; readonly y: number }): string =>
  `translate(${Math.round(x)}px, ${Math.round(y)}px)`
interface Input {
  readonly viewport: Viewport
  readonly children: ReactNode
}
/**
 * The board under its frames. They stand on it in units of the board, so to move or zoom it only this one element
 * changes, however many frames there are.
 */
export function World({ viewport, children }: Input): ReactNode {
  const place = placeOfZero(viewport)
  if (place === undefined) return null
  return (
    <div className="ao-world" style={{ transform: `translate(${place.x}px, ${place.y}px) scale(${place.zoom})` }}>
      {children}
    </div>
  )
}
/** The part of the board that a frame is drawn on, in whole units, which are the same place at every zoom. */
export function spotOf({ left, top, right, bottom }: Region) {
  const x = Math.floor(left),
    y = Math.floor(top)
  return { x, y, width: Math.ceil(right) - x, height: Math.ceil(bottom) - y }
}
/**
 * What is in sight with some room around it. It goes in steps, so what is drawn stays the same for most of the way while
 * the board moves.
 */
export function around({ left, top, right, bottom }: Region): Region {
  const step = 2 ** Math.ceil(Math.log2(Math.max(right - left, bottom - top) / 4)),
    down = (at: number) => (Math.floor(at / step) - 1) * step,
    up = (at: number) => (Math.ceil(at / step) + 1) * step
  return { left: down(left), top: down(top), right: up(right), bottom: up(bottom) }
}
