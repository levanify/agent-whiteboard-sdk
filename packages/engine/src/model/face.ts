import { cosine, sine } from '../drawing/layout/turning.ts'
import type { Frame } from './frame.ts'
import { insidePath, shapeIn, shapeKinds, titleHeight } from './shape.ts'
import type { Style } from './style.ts'

interface Sized extends Partial<Pick<Frame, 'style' | 'tags' | 'reactions' | 'card'>> {
  readonly width: number
  readonly height: number
}
function boundsOf(item: Sized, x: number, y: number, above: number, below: number) {
  const degrees = item.style?.degrees ?? 0
  if (degrees === 0) return { left: x, top: y - above, right: x + item.width, bottom: y + item.height + below }
  const cx = x + item.width / 2,
    cy = y + item.height / 2
  const c = cosine(degrees),
    s = sine(degrees)
  const halfWidth = (item.width * Math.abs(c) + item.height * Math.abs(s)) / 2,
    halfHeight = (item.height * Math.abs(c) + item.width * Math.abs(s)) / 2
  return {
    left: cx - halfWidth + Math.min(0, above * s, -below * s),
    right: cx + halfWidth + Math.max(0, above * s, -below * s),
    top: cy - halfHeight - Math.max(0, above * c, -below * c),
    bottom: cy + halfHeight - Math.min(0, above * c, -below * c),
  }
}
export const faceBounds = (item: Sized, x: number, y: number) => boundsOf(item, x, y, 0, 0)
/** The size of tags and reactions, which goes with the size of the text. */
export const extraSize = ({ style }: Partial<Pick<Frame, 'style'>>): number =>
  Math.max(4, Math.min(80, (style?.size ?? 14) * 0.75))
/** The box around all that is drawn, with the title above a section and the tags and reactions at the lower edge. */
export const paintBounds = (item: Sized, x: number, y: number) =>
  boundsOf(
    item,
    x,
    y,
    titleHeight(item),
    (item.tags === undefined || item.card !== undefined) && item.reactions === undefined ? 0 : extraSize(item) * 2.5,
  )

interface Point {
  readonly x: number
  readonly y: number
}
const isBox = ({ preset, outline }: Pick<Style, 'preset' | 'outline'>): boolean =>
  outline === undefined && shapeKinds[preset].drawn === 'rect'
const isWhole = ({ preset, outline }: Pick<Style, 'preset' | 'outline'>): boolean =>
  outline === undefined && 'isLabelWider' in shapeKinds[preset]
type PlacedFace = Sized & Point & Partial<Pick<Frame, 'artwork'>>
export function insideFace(item: PlacedFace, point: Point) {
  const { width, height, style } = item,
    degrees = style?.degrees ?? 0
  const x = point.x - item.x - width / 2,
    y = point.y - item.y - height / 2
  const c = cosine(degrees),
    s = sine(degrees)
  const across = (x * c + y * s) / width,
    down = (y * c - x * s) / height
  if (Math.abs(across) > 0.5 || down > 0.5 || down < -0.5 - titleHeight(item) / height) return false
  if (style === undefined || item.artwork !== undefined || isBox(style) || isWhole(style)) return true
  // The library rounds to thousandths, so the shape is drawn at one size however small the frame is.
  const scale = 1000 / Math.max(width, height),
    wide = width * scale,
    high = height * scale
  if (Math.min(wide, high) < 1) return true
  const { silhouette } = shapeIn(style, wide, high)
  return silhouette === undefined || insidePath(silhouette, (across + 0.5) * wide, (down + 0.5) * high)
}
