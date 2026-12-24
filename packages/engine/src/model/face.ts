import { cosine, sine } from '../drawing/layout/turning.ts'
import type { Frame } from './frame.ts'

export function faceBounds(item: Frame, x: number, y: number) {
  const degrees = item.style?.degrees ?? 0
  if (degrees === 0) return { left: x, top: y, right: x + item.width, bottom: y + item.height }
  const cx = x + item.width / 2,
    cy = y + item.height / 2
  const c = Math.abs(cosine(degrees)),
    s = Math.abs(sine(degrees))
  const halfWidth = (item.width * c + item.height * s) / 2,
    halfHeight = (item.height * c + item.width * s) / 2
  return { left: cx - halfWidth, right: cx + halfWidth, top: cy - halfHeight, bottom: cy + halfHeight }
}

interface Point {
  readonly x: number
  readonly y: number
}
type PlacedFace = Pick<Frame, 'width' | 'height' | 'style'> & Point
export function insideFace(item: PlacedFace, point: Point) {
  const degrees = item.style?.degrees ?? 0
  const x = point.x - item.x - item.width / 2,
    y = point.y - item.y - item.height / 2
  const c = cosine(degrees),
    s = sine(degrees)
  const dx = Math.abs(x * c + y * s) / item.width,
    dy = Math.abs(y * c - x * s) / item.height
  return item.style?.preset === 'diamond' ? dx + dy <= 0.5 : Math.max(dx, dy) <= 0.5
}
