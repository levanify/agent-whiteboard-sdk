import {
  type Box,
  type Connector,
  drawnExtent,
  mapDiagram,
  paletteOf,
  type Route,
  type Viewport,
} from '@agent-whiteboard/engine'
import { type PointerEvent, type ReactNode, useState } from 'react'
import { surfaceOf } from '../controls/hooks/frames.ts'
import { pointIn } from '../controls/hooks/place.ts'
import { IconPress } from '../controls/press.tsx'
import { phrase } from '../language/phrase.ts'
import { turnedBy } from './chosen.ts'
import { roughLines } from './drawn-line.tsx'
import type { WorldFrame } from './frame-properties.tsx'
import { mapScale, type Scale } from './sight.ts'
import { movedTo } from './world.tsx'

const size = { width: 184, height: 124 }
const place = 'agent-whiteboard-map'
/** Whether people want to see the map. A page that may keep nothing still works. */
export const mapMemory = {
  keep: (shown: boolean): void => {
    try {
      localStorage.setItem(place, shown ? 'shown' : 'hidden')
    } catch {}
  },
  read: (): boolean => {
    try {
      return localStorage.getItem(place) !== 'hidden'
    } catch {
      return true
    }
  },
}

interface Input {
  readonly frames: readonly WorldFrame[]
  readonly edges: readonly Connector[]
  /** The colour of the board, if it has one of its own. */
  readonly ground: string | undefined
  readonly viewport: Viewport
  readonly center: (point: { readonly x: number; readonly y: number }) => void
  readonly hide: () => void
}
export function Minimap({ frames, edges, ground, viewport, center, hide }: Input): ReactNode {
  const lines = roughLines(edges, frames),
    whole = drawnExtent(frames, lines)
  if (whole === undefined) return null
  return (
    <div className="ao-map">
      <Picture frames={frames} lines={lines} whole={whole} ground={ground} />
      <Look whole={whole} viewport={viewport} center={center} />
      <IconPress icon="close" says={phrase('Hide the map')} onPress={hide} />
    </div>
  )
}

/** The upright box around a frame as it is turned. */
function extentAsTurned({ style, width, height }: WorldFrame) {
  const corners = [
    { x: width, y: height },
    { x: width, y: -height },
  ].map((corner) => turnedBy(corner, style?.degrees ?? 0))
  return {
    width: Math.max(...corners.map(({ x }) => Math.abs(x))),
    height: Math.max(...corners.map(({ y }) => Math.abs(y))),
  }
}
/** White frames would not show on a light map. A shape with no fill shows as its border, and words as a grey spot. */
function tintOf({ style, artwork, label }: WorldFrame): string | undefined {
  if (artwork !== undefined) return '#a9b1bf'
  if (style?.fill === 'none') return label === '' ? undefined : 'rgb(120 128 145 / 35%)'
  const fill = style?.fill.toLowerCase() ?? '#ffffff'
  return fill === '#ffffff' ? '#d3d8e2' : fill
}
/** What the map shows of a frame: itself as it is turned, or the part that its parent does not cut off. */
export function seenOnMap(frame: WorldFrame): (Box & { readonly degrees: number }) | undefined {
  const { paint, style, x, y, width, height } = frame,
    degrees = style?.degrees ?? 0
  if (paint == null) return undefined
  const box = { x: paint.left, y: paint.top, width: paint.right - paint.left, height: paint.bottom - paint.top },
    whole = extentAsTurned(frame),
    isWhole = box.width >= whole.width - 1 && box.height >= whole.height - 1
  return degrees !== 0 && isWhole ? { x, y, width, height, degrees } : { ...box, degrees: 0 }
}
/** Drawn again only when the board changes, and not when somebody looks elsewhere. */
interface Drawn {
  readonly frames: readonly WorldFrame[]
  readonly lines: readonly Route[]
  readonly whole: Box
  readonly ground: string | undefined
}
function Picture({ frames, lines, whole, ground }: Drawn): ReactNode {
  const draw = (canvas: HTMLCanvasElement | null) => {
    const surface = canvas === null ? undefined : surfaceOf(canvas)
    if (surface === undefined) return
    const { context } = surface,
      { by, from } = mapScale(whole, size),
      region = { left: whole.x, top: whole.y, right: whole.x + whole.width, bottom: whole.y + whole.height }
    const box = ({ x, y, width, height }: Box, fill: string | undefined, degrees = 0) => {
      const wide = Math.max(1, width * by),
        high = Math.max(1, height * by),
        at = [-wide / 2, -high / 2, wide, high] as const
      context.save()
      context.translate((x - from.x) * by + wide / 2, (y - from.y) * by + high / 2)
      context.rotate((degrees * Math.PI) / 180)
      if (fill !== undefined) {
        context.fillStyle = fill
        context.fillRect(...at)
      }
      if (wide > 3 && high > 3) context.strokeRect(...at)
      context.restore()
    }
    context.clearRect(0, 0, size.width, size.height)
    context.strokeStyle = 'rgb(120 128 145 / 60%)'
    context.lineWidth = 0.5
    for (const frame of frames) {
      const seen = seenOnMap(frame)
      if (seen !== undefined) box(seen, tintOf(frame), seen.degrees)
      if (frame.branches !== undefined)
        for (const { node, visible, look } of mapDiagram(frame, region))
          if (visible)
            box(
              { x: node.x - 84, y: node.y - 26, width: 168, height: 52 },
              frame.style?.accent === undefined && look.stroke === usualBranch ? '#c5d6e6' : look.fill,
            )
    }
    context.strokeStyle = 'rgb(120 128 145)'
    context.lineWidth = 1
    for (const { points } of lines) {
      context.beginPath()
      for (const { x, y } of points) context.lineTo((x - from.x) * by, (y - from.y) * by)
      context.stroke()
    }
  }
  return <canvas ref={draw} style={{ ...size, background: ground }} />
}

const usualBranch = paletteOf().branch.stroke

function Look({
  whole,
  viewport,
  center,
}: Omit<Input, 'frames' | 'edges' | 'ground' | 'hide'> & { readonly whole: Box }): ReactNode {
  const [grip, setGrip] = useState<{ readonly x: number; readonly y: number; readonly scale: Scale }>()
  const scale = grip?.scale ?? mapScale(whole, size),
    { left, top, right, bottom } = viewport.region
  const { from, by } = scale,
    box = { x: (left - from.x) * by, y: (top - from.y) * by, width: (right - left) * by, height: (bottom - top) * by }
  // Rounded, so that they stay the same while the board moves.
  const [wide, high] = [box.width, box.height].map((length) => Math.max(6, Math.round(length)))
  const go = (x: number, y: number) =>
    center({
      x: from.x + Math.max(0, Math.min(size.width, x)) / by,
      y: from.y + Math.max(0, Math.min(size.height, y)) / by,
    })
  const begin = (event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const { x, y } = pointIn(event.currentTarget, event),
      middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    const isInside = x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height
    // The box follows from where it was taken. A press beside it brings it there.
    setGrip({ x: isInside ? middle.x - x : 0, y: isInside ? middle.y - y : 0, scale })
    if (!isInside) go(x, y)
  }
  return (
    <div
      className="ao-map-look"
      role="img"
      aria-label={phrase('Map of the board. Drag to look elsewhere')}
      onPointerDown={begin}
      onPointerMove={(event) => {
        if (grip === undefined) return
        const { x, y } = pointIn(event.currentTarget, event)
        go(x + grip.x, y + grip.y)
      }}
      onPointerUp={() => setGrip(undefined)}
      onLostPointerCapture={() => setGrip(undefined)}
    >
      <span
        style={{
          transform: movedTo(box),
          width: wide,
          height: high,
        }}
      />
    </div>
  )
}
