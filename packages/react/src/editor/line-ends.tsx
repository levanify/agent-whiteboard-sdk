import { isRefusal, type Viewport } from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'
import type { WorldFrame } from './frame-properties.tsx'
import { type Side, sideNames } from './steps.ts'

export interface Point {
  readonly x: number
  readonly y: number
}
type LineEnd = Point | { readonly id: string; readonly side: Side | 'auto' }
export interface Aimed {
  readonly end: LineEnd
  readonly frame?: WorldFrame
}
export interface Grounds {
  readonly frames: readonly WorldFrame[]
  readonly blocked: ReadonlySet<string>
  readonly omitted: ReadonlySet<string>
}

const dotOf = ({ x, y, width, height }: WorldFrame, side: Side): Point => ({
  x: side === 'left' ? x : side === 'right' ? x + width : x + width / 2,
  y: side === 'top' ? y : side === 'bottom' ? y + height : y + height / 2,
})
/** An end at a point on the board, whatever is there. */
export const looseAt = ({ x, y }: Point): Aimed => ({ end: { x: Math.round(x), y: Math.round(y) } })
/**
 * What an end takes hold of at a point: a frame, one side of it when the point is at the middle of that side, or
 * nothing. A frame around other frames is taken only by its border, so that lines can be drawn inside it.
 */
export function endAt({ frames, blocked, omitted }: Grounds, { x, y }: Point, zoom: number, except?: string): Aimed {
  const near = 10 / zoom,
    parents = new Set(frames.map((frame) => frame.parent))
  const depth = (frame: WorldFrame) =>
    Math.min(x - frame.x, frame.x + frame.width - x, y - frame.y, frame.y + frame.height - y)
  const open = frames.filter(
    (frame) =>
      frame.id !== except &&
      !frame.locked &&
      !blocked.has(frame.id) &&
      !omitted.has(frame.id) &&
      frame.artwork?.kind !== 'ink' &&
      depth(frame) >= -near &&
      (!parents.has(frame.id) || depth(frame) <= near),
  )
  const frame = open.findLast((one) => depth(one) >= 0) ?? open.at(-1)
  if (frame === undefined) return looseAt({ x, y })
  const reach = Math.min(16 / zoom, Math.min(frame.width, frame.height) / 3)
  const side = sideNames.find((side) => {
    const dot = dotOf(frame, side)
    return Math.hypot(dot.x - x, dot.y - y) <= reach
  })
  return { end: { id: frame.id, side: side ?? 'auto' }, frame }
}

/** The frame that an end would take hold of, with the middle of each side to aim at. */
export function EndTarget({ end, frame, viewport }: Aimed & { readonly viewport: Viewport }): ReactNode {
  if (frame === undefined) return null
  const corner = viewport.project({ space: 'world', x: frame.x, y: frame.y }),
    { zoom } = viewport.camera
  if (isRefusal(corner)) return null
  return (
    <g className="ao-line-target">
      <rect x={corner.x} y={corner.y} width={frame.width * zoom} height={frame.height * zoom} rx={6} />
      {sideNames.map((side) => {
        const dot = dotOf(frame, side)
        return (
          <circle
            key={side}
            cx={corner.x + (dot.x - frame.x) * zoom}
            cy={corner.y + (dot.y - frame.y) * zoom}
            r={'side' in end && end.side === side ? 7 : 4}
          />
        )
      })}
    </g>
  )
}
