import { titleHeight } from '@agent-whiteboard/engine'
import { type PointerEvent, type ReactNode, useState } from 'react'
import { phrase } from '../language/phrase.ts'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import { dotsAway } from './selection.tsx'

interface Input extends Controls {
  readonly frame: WorldFrame
  readonly zoom: number
  /** Swimlanes stand straight. */
  readonly turns: boolean
  /** For fingers there is more room between this and the dot above the frame. */
  readonly touches: boolean
  readonly revision: number
}
/** The turn from straight up to a point, clockwise. In whole degrees, or in steps of 15. */
export function turnTo(across: number, down: number, inSteps: boolean): number {
  const step = inSteps ? 15 : 1,
    turn = Math.round((Math.atan2(across, -down) * 180) / Math.PI / step) * step
  return turn === -180 ? 180 : turn + 0
}
/** The dot above the chosen frame that turns it. It belongs directly inside the box of the selection. */
export function RotateHandle({ frame, zoom, turns, touches, revision, can, send }: Input): ReactNode {
  const [turning, setTurning] = useState<{ readonly pointer: number; readonly degrees: number }>()
  if (!can('restyleFrames') || !turns) return null
  const had = frame.style?.degrees ?? 0,
    degrees = turning?.degrees ?? had
  const width = frame.width * zoom,
    height = frame.height * zoom,
    reach = height / 2 + titleHeight(frame) * zoom + (touches ? dotsAway(frame, true) + 44 : 46),
    angle = (degrees * Math.PI) / 180
  const follow = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.parentElement?.getBoundingClientRect()
    if (box === undefined) return degrees
    return turnTo(event.clientX - box.left - box.width / 2, event.clientY - box.top - box.height / 2, event.shiftKey)
  }
  return (
    <>
      {turning === undefined ? null : (
        <span className="ao-board-turning" style={{ transform: `rotate(${degrees}deg)` }} />
      )}
      <button
        type="button"
        tabIndex={-1}
        className="ao-board-rotate"
        title={phrase('Drag to turn. Hold Shift for steps of 15 degrees')}
        aria-label={phrase('Turn the frame')}
        style={{ left: width / 2 + Math.sin(angle) * reach, top: height / 2 - Math.cos(angle) * reach }}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return
          event.stopPropagation()
          event.currentTarget.setPointerCapture(event.pointerId)
          setTurning({ pointer: event.pointerId, degrees: had })
        }}
        onPointerMove={(event) => {
          if (turning?.pointer !== event.pointerId) return
          event.stopPropagation()
          setTurning({ ...turning, degrees: follow(event) })
        }}
        onPointerUp={(event) => {
          if (turning?.pointer !== event.pointerId) return
          event.stopPropagation()
          setTurning(undefined)
          if (turning.degrees !== had)
            send(
              [{ edit: 'restyleFrames', ids: [frame.id], set: { degrees: turning.degrees } }],
              'Turn frame',
              revision,
            )
        }}
        onPointerCancel={() => setTurning(undefined)}
        onLostPointerCapture={() => setTurning(undefined)}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        {turning === undefined ? null : `${degrees}°`}
      </button>
    </>
  )
}
