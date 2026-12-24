import {
  type Connector,
  framesOf,
  isRefusal,
  labelRoom,
  labelsOf,
  placeOn,
  pointAlong,
  type Route,
  relocated,
  revised,
  type Viewport,
} from '@agent-whiteboard/engine'
import type { PointerEvent, ReactNode } from 'react'
import { phrase } from '../language/phrase.ts'
import type { Command, WorldFrame } from './frame-properties.tsx'
import { type Aimed, endAt, type Grounds, looseAt, type Point } from './line-ends.tsx'

/** What the pointer holds of a line. A leg is the part between two stops, and pulling it makes a bend. */
export type Grip =
  | { readonly kind: 'from' | 'to' | 'line' }
  | { readonly kind: 'label'; readonly which: string | undefined }
  | { readonly kind: 'bend' | 'leg'; readonly index: number }
export interface Pull {
  readonly pointer: number
  readonly grip: Grip
  readonly edge: Connector
  /** The line as it was drawn before it was pulled. */
  readonly path: Route
  readonly start: Point
  readonly now: Point
  /** The end lets go of every frame, also of one that is under it. */
  readonly isLoose: boolean
  readonly isMoving: boolean
  readonly revision: number
}
interface Pulled {
  readonly draft: Connector | undefined
  readonly edit: Command
  readonly says: string
  readonly aim?: Aimed
}

/** A bend in line with the stop before or after it, if it is nearly so. */
function aligned(at: Point, stops: readonly (Point | undefined)[], near: number): Point {
  const snap = (axis: 'x' | 'y') =>
    stops.find((stop) => stop !== undefined && Math.abs(stop[axis] - at[axis]) <= near)?.[axis] ?? Math.round(at[axis])
  return { x: snap('x'), y: snap('y') }
}
/** The line as it is while it is pulled, and the edit that makes it so. */
export function pulled(
  { grip, edge, path, start, now, isLoose }: Pull,
  grounds: Grounds,
  zoom: number,
): Pulled | undefined {
  const { id } = edge,
    boxes = new Map<string, WorldFrame>(grounds.frames.map((frame) => [frame.id, frame]))
  const after = (change: Parameters<typeof revised>[1]) => {
    const next = revised(edge, change, (key) => boxes.get(key))
    return isRefusal(next) ? undefined : next
  }
  if (grip.kind === 'from' || grip.kind === 'to') {
    const other = grip.kind === 'from' ? edge.to : edge.from,
      aim = isLoose ? looseAt(now) : endAt(grounds, now, zoom, 'id' in other ? other.id : undefined),
      change = grip.kind === 'from' ? { from: aim.end } : { to: aim.end }
    return {
      draft: after(change),
      edit: { edit: 'reconnectFrames', id, ...change },
      says: 'Move the end of a line',
      aim,
    }
  }
  if (grip.kind === 'label') {
    const labelAt = Math.round(placeOn(path, now).share * 1000) / 1000
    const { which } = grip,
      label = path.more.find((one) => one.which === which)
    return {
      draft:
        label === undefined
          ? after({ labelAt })
          : after({ moreLabels: [{ id: label.which, is: { text: label.text, at: labelAt } }] }),
      edit: { edit: 'labelConnector', id, ...(which === undefined ? {} : { which }), labelAt },
      says: 'Move a label',
    }
  }
  if (grip.kind === 'line' && framesOf(edge).length === 0) {
    const by = { x: Math.round(now.x - start.x), y: Math.round(now.y - start.y) }
    return {
      draft: relocated(edge, (key) => key, by),
      edit: { edit: 'moveConnectors', ids: [id], ...by },
      says: 'Move a line',
    }
  }
  if (edge.semantic?.kind === 'message') return undefined
  const at = 'index' in grip ? grip.index : placeOn(path, start).leg,
    stops = [path.points[0], ...path.bends, path.points.at(-1)],
    isBend = grip.kind === 'bend',
    bend = aligned(now, [stops[at], stops[isBend ? at + 2 : at + 1]], 6 / zoom),
    bends = path.bends.toSpliced(at, isBend ? 1 : 0, bend)
  return { draft: after({ bends }), edit: { edit: 'bendConnector', id, bends }, says: 'Bend a line' }
}

interface Held {
  readonly path: Route
  readonly viewport: Viewport
  /** How near a press has to be, in pixels. */
  readonly reach: number
  readonly press: (grip: Grip) => (event: PointerEvent<SVGElement>) => void
}
/**
 * The ends, the bends, and a small dot between them to pull a new bend out of. They lie over all lines, and so do the
 * places where the labels of this one are held.
 */
export function LineHandles({ path, viewport, reach, press }: Held): ReactNode {
  const { zoom } = viewport.camera,
    labels = labelsOf(path).map(({ which, ...label }) => ({ which, room: labelRoom(label, path.look) })),
    more = 10 / zoom
  const isOnLabel = (at: Point) =>
    labels.some(
      ({ room: { x, y, width, height } }) =>
        at.x > x - more && at.x < x + width + more && at.y > y - more && at.y < y + height + more,
    )
  const handle = (key: string, at: Point | undefined, says: string, grip: Grip) => {
    const pixel = at === undefined ? undefined : viewport.project({ space: 'world', x: at.x, y: at.y })
    if (pixel === undefined || isRefusal(pixel)) return null
    return (
      <g key={key} className="ao-line-handle" data-kind={grip.kind} onPointerDown={press(grip)}>
        <title>{says}</title>
        <circle cx={pixel.x} cy={pixel.y} r={reach} fill="transparent" stroke="none" />
        <circle cx={pixel.x} cy={pixel.y} r={grip.kind === 'leg' ? 4 : 6} />
      </g>
    )
  }
  return (
    <>
      {labels.map(({ which, room }) => {
        const pixel = viewport.project({ space: 'world', x: room.x, y: room.y })
        return isRefusal(pixel) ? null : (
          <rect
            key={which ?? 0}
            className="ao-line-label"
            data-grip="label"
            x={pixel.x}
            y={pixel.y}
            width={room.width * zoom}
            height={room.height * zoom}
            onPointerDown={press({ kind: 'label', which })}
          />
        )
      })}
      {path.semantic?.kind === 'message'
        ? null
        : path.legs.map((leg, index) =>
            handle(
              `leg ${index}`,
              [0.5, 0.25, 0.75].map((share) => pointAlong(leg, share)).find((at) => !isOnLabel(at)),
              phrase('Drag to bend the line'),
              { kind: 'leg', index },
            ),
          )}
      {path.bends.map((bend, index) =>
        handle(`bend ${index}`, bend, phrase('Drag to move. Double-click to remove'), { kind: 'bend', index }),
      )}
      {handle('from', path.points[0], phrase('Drag to a frame or to an empty place'), { kind: 'from' })}
      {handle('to', path.points.at(-1), phrase('Drag to a frame or to an empty place'), { kind: 'to' })}
    </>
  )
}
