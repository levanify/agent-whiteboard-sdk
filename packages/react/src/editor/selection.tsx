import { boxAsTurned, isRefusal, type Viewport } from '@agent-whiteboard/engine'
import { type PointerEvent, type ReactNode, useState } from 'react'
import { useModel } from '../controls/hooks/use-model.ts'
import { type MessageOf, updating } from '../controls/model.ts'
import { perLanguage, phrase } from '../language/phrase.ts'
import type { Corner } from './changes.ts'
import type { Box, Point } from './chosen.ts'
import { type EndCommand, type Ending, type EndMessages, kept, left } from './ending-updates.ts'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import { writingKey } from './keys.ts'
import { inkOn, schemeOn } from './on-canvas.ts'
import { connecting, type Side, sideNames } from './steps.ts'
import { movedTo } from './world.tsx'
import { writingLook } from './writing-look.ts'

/** The sides come first, so that the corners lie over their ends. */
const corners: readonly Corner[] = ['n', 'e', 's', 'w', 'nw', 'ne', 'sw', 'se']
interface Around {
  readonly box: Box
  readonly viewport: Viewport
  /** Not there for what has no other size. */
  readonly pressCorner: ((event: PointerEvent, corner: Corner) => void) | undefined
  /** How far the box is turned around its middle, together with what is in it. */
  readonly degrees: number
  /** Says how large it is, while that changes. */
  readonly showsSize: boolean
  readonly children?: ReactNode
}
/** The box around what is chosen, with the corners and sides that resize it. */
export function Selection({ box, viewport, pressCorner, degrees, showsSize, children }: Around): ReactNode {
  const at = viewport.project({ space: 'world', x: box.x, y: box.y }),
    { zoom } = viewport.camera
  if (isRefusal(at)) return null
  return (
    <div
      className="ao-board-selection"
      style={{ transform: movedTo(at), width: box.width * zoom, height: box.height * zoom }}
    >
      <div className="ao-board-around" style={{ transform: `rotate(${degrees}deg)` }}>
        {pressCorner === undefined
          ? null
          : corners.map((corner) => (
              <span
                key={corner}
                className={corner.length === 1 ? 'ao-board-side' : 'ao-board-corner'}
                data-corner={corner}
                onPointerDown={(event) => pressCorner(event, corner)}
                onDoubleClick={(event) => event.stopPropagation()}
              />
            ))}
      </div>
      {showsSize ? (
        <output className="ao-board-size">{`${Math.round(box.width)} × ${Math.round(box.height)}`}</output>
      ) : null}
      {children}
    </div>
  )
}

/** How far the dots stand from the frame. For fingers, the grips of a table need the place right beside it. */
export const dotsAway = ({ matrix }: WorldFrame, touches: boolean): number =>
  !touches ? 18 : matrix === undefined || matrix.plot !== undefined ? 24 : 68

const sayings: Readonly<Record<Side, string>> = perLanguage(() => ({
  top: phrase('Connect from the top'),
  right: phrase('Connect from the right'),
  bottom: phrase('Connect from the bottom'),
  left: phrase('Connect from the left'),
}))
interface Pull {
  readonly pointer: number
  readonly from: Point
  readonly by: Point
  readonly side: Side
}
interface Input extends Controls {
  readonly frame: WorldFrame
  readonly viewport: Viewport
  /** For fingers the dots stand further away, so that they leave the corners free. */
  readonly touches: boolean
  readonly revision: number
  readonly frameAt: (world: Point) => WorldFrame | undefined
  readonly select: (id: string) => void
  /** Adds a connected frame on this side. */
  readonly grow: (side: Side) => void
}
/** The dots that pull an arrow out of the chosen frame. */
export function Dots({ frame, viewport, touches, revision, frameAt, select, grow, send }: Input): ReactNode {
  const [pull, setPull] = useState<Pull>()
  const { zoom } = viewport.camera
  const shown = boxAsTurned(frame),
    middle = { x: (frame.width / 2) * zoom, y: (frame.height / 2) * zoom },
    across = (shown.width / 2) * zoom + dotsAway(frame, touches),
    down = (shown.height / 2) * zoom + dotsAway(frame, touches)
  const dots: Readonly<Record<Side, Point>> = {
    left: { x: middle.x - across, y: middle.y },
    right: { x: middle.x + across, y: middle.y },
    top: { x: middle.x, y: middle.y - down },
    bottom: { x: middle.x, y: middle.y + down },
  }
  const finish = ({ side, by }: Pull) => {
    const dot = dots[side]
    if (Math.hypot(by.x, by.y) <= (touches ? 10 : 6)) {
      grow(side)
      return
    }
    const end = { x: frame.x + (dot.x + by.x) / zoom, y: frame.y + (dot.y + by.y) / zoom },
      target = frameAt(end)
    if (target?.id === frame.id) return
    const { id, edits } = connecting(frame, side, target, end)
    if (send(edits, target === undefined ? 'Add a connected frame' : 'Connect frames', revision)) select(id)
  }
  const handle = (side: Side) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (!event.isPrimary || event.button !== 0) return
      event.stopPropagation()
      event.currentTarget.setPointerCapture(event.pointerId)
      setPull({ pointer: event.pointerId, from: { x: event.clientX, y: event.clientY }, by: { x: 0, y: 0 }, side })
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
    onLostPointerCapture: () => setPull(undefined),
    onDoubleClick: (event: { stopPropagation: () => void }) => event.stopPropagation(),
  })
  const from = pull === undefined ? undefined : dots[pull.side]
  return (
    <>
      {sideNames.map((side) => (
        <button
          key={side}
          type="button"
          tabIndex={-1}
          className="ao-board-dot"
          title={phrase('Drag to connect. Click to add a connected frame')}
          aria-label={sayings[side]}
          style={{ left: dots[side].x, top: dots[side].y }}
          {...handle(side)}
        />
      ))}
      {pull === undefined || from === undefined ? null : (
        <svg className="ao-board-pull" aria-hidden="true">
          <line x1={from.x} y1={from.y} x2={from.x + pull.by.x} y2={from.y + pull.by.y} />
        </svg>
      )}
    </>
  )
}

interface Write {
  readonly frame: WorldFrame
  readonly isOnPaper: boolean
  readonly viewport: Viewport
  readonly done: (label: string | undefined) => void
  readonly issue: (says: string | undefined) => void
  /** Somebody deleted the frame. This is how it was. */
  readonly isGone: boolean
  readonly mayWrite: boolean
}
/** The same end as for a text with looks. */
const endOfLabel = updating<Ending, EndCommand, EndMessages>({ Kept: kept, Left: left })
/** Writing on the frame itself. Enter and Escape keep it, Shift+Enter starts a line. */
export function LabelField({ frame, isOnPaper, viewport, done, issue, isGone, mayWrite }: Write): ReactNode {
  const now = isGone ? undefined : frame.label
  const [label, setLabel] = useState<string>(frame.label),
    [, change] = useModel((): Ending => ({ opened: now, told: undefined }), endOfLabel)
  const end = (field: HTMLElement, leaves: boolean) => {
    const message: MessageOf<EndMessages> = {
      _tag: leaves ? 'Left' : 'Kept',
      now,
      mine: label,
      label: now,
      isEmpty: label.trim() === '',
      mayWrite,
    }
    for (const command of change(message))
      if (command._tag === 'Done') done(command.keeps ? label : undefined)
      else if (command._tag === 'Issue') issue(command.says)
      else requestAnimationFrame(() => field.focus({ preventScroll: true }))
  }
  const at = viewport.project({ space: 'world', x: frame.x, y: frame.y })
  if (isRefusal(at)) return null
  const { zoom } = viewport.camera
  return (
    <textarea
      autoFocus
      aria-label={phrase('Label')}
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
        color: inkOn(frame),
        ...schemeOn(isOnPaper),
        ...writingLook(frame),
      }}
      onFocus={(event) => {
        if (label === frame.label) event.currentTarget.select()
      }}
      onChange={(event) => setLabel(event.currentTarget.value)}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onBlur={(event) => end(event.currentTarget, false)}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.nativeEvent.isComposing) return
        if (writingKey(event) !== 'keep') return
        event.preventDefault()
        end(event.currentTarget, event.key === 'Escape')
      }}
    />
  )
}
