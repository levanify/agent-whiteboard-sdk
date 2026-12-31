import type { Box, Region } from '@agent-whiteboard/engine'

export interface Size {
  readonly width: number
  readonly height: number
}
export interface Camera {
  readonly center: { readonly x: number; readonly y: number }
  readonly zoom: number
}
export const middleOf = ({ x, y, width, height }: Box) => ({ x: x + width / 2, y: y + height / 2 })

/** Where to look from to see all of a box, no closer than `most`. */
export function sightOf(box: Box, { width, height }: Size, most: number, margin = 80, beside = margin): Camera {
  const zoom = Math.min((width - beside) / box.width, (height - margin) / box.height, most)
  return { center: middleOf(box), zoom: Math.max(1 / 64, Math.min(64, zoom)) }
}
/** A slide leaves room for the bars above and below. A narrow screen has nothing to spare at the sides. */
export const slideSight = (slide: Box, size: Size): Camera =>
  sightOf(slide, size, 8, 128, Math.min(128, size.width / 12))
/** Goes to a box. The zoom stays if the box fits and can be read. */
export function lookAt(box: Box, size: Size, zoom: number): Camera {
  const { zoom: whole } = sightOf(box, size, 64)
  return { center: middleOf(box), zoom: Math.min(whole, zoom < 0.5 ? 1 : zoom) }
}

/** How something drawn from one camera must be moved to look as if it were still drawn from another one. */
export interface Move {
  readonly x: number
  readonly y: number
  readonly scale: number
}
export const moveFrom = (before: Camera, now: Camera): Move => ({
  x: (now.center.x - before.center.x) * before.zoom,
  y: (now.center.y - before.center.y) * before.zoom,
  scale: before.zoom / now.zoom,
})
/** What the screen showed before a move, from what it shows after it. */
export function before({ left, top, right, bottom }: Region, zoom: number, { x, y, scale }: Move): Region {
  // A move counts from the middle of the screen.
  const [across, down] = [(right - left) / scale / 2, (bottom - top) / scale / 2],
    middle = { x: (left + right) / 2 - x / scale / zoom, y: (top + bottom) / 2 - y / scale / zoom }
  return { left: middle.x - across, top: middle.y - down, right: middle.x + across, bottom: middle.y + down }
}
/** Whether something is on the screen or no further from it than one more screen. */
export function isNear(box: Region, { left, top, right, bottom }: Region): boolean {
  const [wide, high] = [right - left, bottom - top]
  return box.left < right + wide && box.right > left - wide && box.top < bottom + high && box.bottom > top - high
}

/** The whole board on a small map. */
export interface Scale {
  readonly from: { readonly x: number; readonly y: number }
  readonly by: number
}
export function mapScale({ x, y, width, height }: Box, map: Size): Scale {
  const by = Math.min(map.width / (width * 1.1), map.height / (height * 1.1))
  return { by, from: { x: x + width / 2 - map.width / by / 2, y: y + height / 2 - map.height / by / 2 } }
}
