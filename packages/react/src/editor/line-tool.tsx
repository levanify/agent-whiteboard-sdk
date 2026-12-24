import { type Connector, connected, isRefusal, routeEach, type Viewport } from '@agent-whiteboard/engine'
import { type PointerEvent, type ReactNode, useState } from 'react'
import { pointIn } from '../controls/hooks/place.ts'
import { DrawnLine, placedAt } from './drawn-line.tsx'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import { type Aimed, EndTarget, endAt, type Grounds, looseAt, type Point } from './line-ends.tsx'

export type LineKind = 'line' | 'arrow'
/** The nearest point from which the line goes level, upright or at half a right angle. */
function straightened(from: Point, { x, y }: Point): Point {
  const across = x - from.x,
    down = y - from.y,
    turn = (Math.round(Math.atan2(down, across) / (Math.PI / 4)) * Math.PI) / 4,
    length = across * Math.cos(turn) + down * Math.sin(turn)
  return { x: from.x + length * Math.cos(turn), y: from.y + length * Math.sin(turn) }
}
interface Pad extends Grounds, Pick<Controls, 'send'> {
  readonly kind: LineKind
  readonly viewport: Viewport
  readonly edges: readonly Connector[]
  readonly revision: number
  readonly done: (id: string) => void
}
interface Drawing {
  readonly pointer: number
  readonly start: Point
  readonly from: Aimed['end']
  readonly revision: number
}
/** Draws a line from where the pointer goes down to where it goes up. An end over a frame takes hold of it. */
export function LinePad(props: Pad): ReactNode {
  const { kind, viewport, frames, revision, send, done } = props,
    { zoom } = viewport.camera
  const [drawing, setDrawing] = useState<Drawing>()
  const [aimed, setAimed] = useState<Aimed>()
  const look = { line: 'straight', toHead: kind === 'line' ? 'none' : null } as const
  const read = (event: PointerEvent<HTMLDivElement>) => {
    const world = viewport.unproject({ ...pointIn(event.currentTarget, event), space: 'pixel' })
    if (isRefusal(world)) return undefined
    const at = event.shiftKey && drawing !== undefined ? straightened(drawing.start, world) : world,
      held = drawing !== undefined && 'id' in drawing.from ? drawing.from.id : undefined
    return { at, aim: event.ctrlKey || event.metaKey ? looseAt(at) : endAt(props, at, zoom, held) }
  }
  const byId = new Map<string, WorldFrame>(frames.map((frame) => [frame.id, frame]))
  const draft =
    drawing === undefined || aimed === undefined
      ? undefined
      : connected({ id: 'e_draft', from: drawing.from, to: aimed.end, ...look }, (id) => byId.get(id))
  const path =
    draft === undefined || isRefusal(draft) ? undefined : routeEach([draft], frames, [...props.edges, draft])[0]?.path
  const finish = (event: PointerEvent<HTMLDivElement>) => {
    if (drawing?.pointer !== event.pointerId) return
    event.stopPropagation()
    setDrawing(undefined)
    const now = read(event)
    if (now === undefined || Math.hypot(now.at.x - drawing.start.x, now.at.y - drawing.start.y) * zoom < 5) return
    const id = `e_${crypto.randomUUID().replaceAll('-', '')}`,
      says = kind === 'line' ? 'Draw a line' : 'Draw an arrow'
    if (send([{ edit: 'connectFrames', id, from: drawing.from, to: now.aim.end, ...look }], says, drawing.revision))
      done(id)
  }
  return (
    <div
      className="ao-line-pad"
      onPointerDown={(event) => {
        event.stopPropagation()
        const now = event.isPrimary && event.button === 0 ? read(event) : undefined
        if (now === undefined) return
        event.currentTarget.setPointerCapture(event.pointerId)
        setDrawing({ pointer: event.pointerId, start: now.at, from: now.aim.end, revision })
        setAimed(now.aim)
      }}
      onPointerMove={(event) => {
        event.stopPropagation()
        if (drawing === undefined || drawing.pointer === event.pointerId) setAimed(read(event)?.aim)
      }}
      onPointerUp={finish}
      onPointerCancel={() => setDrawing(undefined)}
      onLostPointerCapture={() => setDrawing(undefined)}
      onPointerLeave={() => setAimed(undefined)}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <svg width="100%" height="100%" aria-hidden="true">
        {aimed === undefined ? null : <EndTarget {...aimed} viewport={viewport} />}
        {path === undefined || isRefusal(path) ? null : (
          <g transform={placedAt(path, viewport)}>
            <DrawnLine path={path} />
          </g>
        )}
      </svg>
    </div>
  )
}
