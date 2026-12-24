import { isRefusal, type Viewport } from '@agent-whiteboard/engine'
import { type PointerEvent, type ReactNode, useState } from 'react'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import { beside, type Corner, connecting, resized, resizing, type Side, sideNames } from './steps.ts'

const corners: readonly Corner[] = ['nw', 'ne', 'sw', 'se']
interface Point {
  readonly x: number
  readonly y: number
}
interface Pull {
  readonly pointer: number
  readonly from: Point
  readonly by: Point
  readonly what: { readonly corner: Corner } | { readonly side: Side }
}
interface Input extends Controls {
  readonly frame: WorldFrame
  readonly viewport: Viewport
  readonly revision: number
  readonly frameAt: (world: Point) => WorldFrame | undefined
  readonly select: (id: string) => void
}
/** The corners that resize the chosen frame, and the dots that pull an arrow out of it. */
export function Selection({ frame, viewport, revision, frameAt, select, send }: Input): ReactNode {
  const [pull, setPull] = useState<Pull>()
  const { zoom } = viewport.camera
  const inWorld = ({ x, y }: Point) => ({ x: x / zoom, y: y / zoom })
  const ratio = frame.artwork?.kind === 'picture' ? frame.width / frame.height : undefined
  const box =
    pull !== undefined && 'corner' in pull.what ? resized(frame, pull.what.corner, inWorld(pull.by), ratio) : frame
  const at = viewport.project({ space: 'world', x: box.x, y: box.y })
  if (isRefusal(at)) return null
  const width = box.width * zoom,
    height = box.height * zoom
  const dots: Readonly<Record<Side, Point>> = {
    left: { x: -18, y: height / 2 },
    right: { x: width + 18, y: height / 2 },
    top: { x: width / 2, y: -18 },
    bottom: { x: width / 2, y: height + 18 },
  }
  const finish = ({ what, by }: Pull) => {
    if ('corner' in what) {
      if (by.x !== 0 || by.y !== 0) send(resizing(frame, box), 'Resize frame', revision)
      return
    }
    const dot = dots[what.side]
    const isPulled = Math.hypot(by.x, by.y) > 6
    const end = isPulled
      ? { x: box.x + (dot.x + by.x) / zoom, y: box.y + (dot.y + by.y) / zoom }
      : beside(frame, what.side)
    const target = isPulled ? frameAt(end) : undefined
    if (target?.id === frame.id) return
    const { id, edits } = connecting(frame, what.side, target, end)
    if (send(edits, target === undefined ? 'Add a connected frame' : 'Connect frames', revision)) select(id)
  }
  const handle = (what: Pull['what']) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (!event.isPrimary || event.button !== 0) return
      event.stopPropagation()
      event.currentTarget.setPointerCapture(event.pointerId)
      setPull({ pointer: event.pointerId, from: { x: event.clientX, y: event.clientY }, by: { x: 0, y: 0 }, what })
    },
    onPointerMove: (event: PointerEvent) => {
      if (pull?.pointer !== event.pointerId) return
      event.stopPropagation()
      setPull({ ...pull, by: { x: event.clientX - pull.from.x, y: event.clientY - pull.from.y } })
    },
    onPointerUp: (event: PointerEvent) => {
      if (pull?.pointer !== event.pointerId) return
      event.stopPropagation()
      setPull(undefined)
      finish(pull)
    },
    onPointerCancel: () => setPull(undefined),
    onDoubleClick: (event: { stopPropagation: () => void }) => event.stopPropagation(),
  })
  const arrow = pull !== undefined && 'side' in pull.what ? { from: dots[pull.what.side], by: pull.by } : undefined
  const canResize = frame.artwork?.kind !== 'ink'
  return (
    <div className="ao-board-selection" style={{ left: at.x, top: at.y, width, height }}>
      {canResize
        ? corners.map((corner) => (
            <span key={corner} className="ao-board-corner" data-corner={corner} {...handle({ corner })} />
          ))
        : null}
      {sideNames.map((side) => (
        <button
          key={side}
          type="button"
          tabIndex={-1}
          className="ao-board-dot"
          title="Drag to connect. Click to add a connected frame"
          aria-label={`Connect from the ${side}`}
          style={{ left: dots[side].x, top: dots[side].y }}
          {...handle({ side })}
        />
      ))}
      {arrow === undefined ? null : (
        <svg className="ao-board-pull" aria-hidden="true">
          <line x1={arrow.from.x} y1={arrow.from.y} x2={arrow.from.x + arrow.by.x} y2={arrow.from.y + arrow.by.y} />
        </svg>
      )}
    </div>
  )
}

interface Write {
  readonly frame: WorldFrame
  readonly viewport: Viewport
  readonly done: (label: string | undefined) => void
}
/** Writing on the frame itself. Enter keeps it, Shift+Enter starts a line, Escape leaves it as it was. */
export function LabelField({ frame, viewport, done }: Write): ReactNode {
  const [label, setLabel] = useState<string>(frame.label)
  const at = viewport.project({ space: 'world', x: frame.x, y: frame.y })
  if (isRefusal(at)) return null
  const { zoom } = viewport.camera
  return (
    <textarea
      autoFocus
      aria-label="Label"
      className="ao-board-writing"
      maxLength={32767}
      value={label}
      style={{
        left: at.x,
        top: at.y,
        width: Math.max(120, frame.width * zoom),
        height: Math.max(48, frame.height * zoom),
        fontSize: Math.max(11, (frame.style?.size ?? 14) * zoom),
        background: frame.style?.fill ?? '#ffffff',
        color: frame.style?.colour ?? '#192738',
      }}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setLabel(event.currentTarget.value)}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onBlur={() => done(label)}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Escape') done(undefined)
        if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault()
          done(label)
        }
      }}
    />
  )
}
