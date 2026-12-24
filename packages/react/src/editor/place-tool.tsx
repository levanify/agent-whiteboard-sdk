import { isRefusal, shapeIn, type Theme, type Viewport } from '@agent-whiteboard/engine'
import { type PointerEvent, type ReactNode, type TouchEvent, useState } from 'react'
import { pointIn } from '../controls/hooks/place.ts'
import { IconPress, Press } from '../controls/press.tsx'
import { nameIn, perLanguage, phrase } from '../language/phrase.ts'
import type { Action } from './actions.ts'
import type { Ready } from './aiming.ts'
import { DropLine } from './cards.tsx'
import type { Box, Point } from './chosen.ts'
import { slackOf } from './fingers.ts'
import type { WorldFrame } from './frame-properties.tsx'
import { Guides } from './guides.tsx'
import { type Aimed, aimed, isSizable, placing } from './placing.ts'
import type { Size } from './sight.ts'
import { snapCorner, snapReach } from './snapping.ts'
import { isKind, isPreset, type Kind, nameOf } from './steps.ts'
import type { Tool } from './tools.ts'

interface Pad {
  readonly kind: Kind | Ready
  readonly frames: readonly WorldFrame[]
  readonly blocked: ReadonlySet<string>
  /** What is on the screen, to line up with. */
  readonly inSight: () => readonly WorldFrame[]
  readonly theme: Theme | undefined
  readonly viewport: Viewport
  readonly grid: boolean
  /** Its size is given, whatever kind it is. */
  readonly isFixed: boolean
  readonly place: (box: Box) => void
}
interface Grip {
  readonly pointer: number
  readonly down: Point
  readonly start: Point
  readonly isDrawn: boolean
  /** The finger is off the screen, and the end of the touch is still to come. */
  readonly isUp?: boolean
}
interface Shown extends Aimed {
  readonly mark: Box | undefined
}
/** Shows where something new goes before it is there. A click puts it there, and a drag draws how large it is. */
export function PlacePad(props: Pad): ReactNode {
  const { kind, frames, blocked, inSight, theme, viewport, grid, isFixed, place } = props,
    { zoom } = viewport.camera
  const [grip, setGrip] = useState<Grip>(),
    [shown, setShown] = useState<Shown>()
  const read = (event: PointerEvent<HTMLDivElement>, held: Grip | undefined) => {
    const world = viewport.unproject({ ...pointIn(event.currentTarget, event), space: 'pixel' })
    if (isRefusal(world)) return undefined
    const rules = event.ctrlKey || event.metaKey ? undefined : { others: inSight(), reach: snapReach / zoom, grid },
      stroke = { from: held?.isDrawn === true ? held.start : undefined, to: world }
    const { box, guides } = aimed(kind, { ...stroke, isEven: event.shiftKey, fromMiddle: event.altKey }, rules)
    return {
      world,
      rules,
      next: {
        box,
        guides,
        mark: typeof kind === 'string' ? placing(kind, box, { frames, blocked, theme }).mark : undefined,
      },
    }
  }
  const stop = () => {
    setGrip(undefined)
    setShown(undefined)
  }
  const down = (event: PointerEvent<HTMLDivElement>) => {
    event.stopPropagation()
    const now = event.isPrimary && event.button === 0 ? read(event, undefined) : undefined
    if (now === undefined) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const { world, rules, next } = now,
      by = rules === undefined ? { x: 0, y: 0 } : snapCorner(world, rules)
    setGrip({
      pointer: event.pointerId,
      down: { x: event.clientX, y: event.clientY },
      start: { x: world.x + by.x, y: world.y + by.y },
      isDrawn: false,
    })
    setShown(next)
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    event.stopPropagation()
    if (grip === undefined ? event.pointerType === 'touch' : grip.pointer !== event.pointerId) return
    const isFar =
      grip !== undefined &&
      Math.hypot(event.clientX - grip.down.x, event.clientY - grip.down.y) >= slackOf(event.pointerType)
    // Until it has moved for sure, a press is a click at the place where it began.
    if (grip !== undefined && !grip.isDrawn && !isFar) return
    const held = grip && { ...grip, isDrawn: !isFixed }
    if (held !== undefined && grip?.isDrawn !== held.isDrawn) setGrip(held)
    setShown(read(event, held)?.next)
  }
  const up = (event: PointerEvent<HTMLDivElement>) => {
    if (grip?.pointer !== event.pointerId) return
    event.stopPropagation()
    // A phone opens its keyboard only at the end of the touch. The mouse events after it would also end the writing.
    if (event.pointerType === 'touch') return setGrip({ ...grip, isUp: true })
    stop()
    if (shown !== undefined) place(shown.box)
  }
  const lift = (event: TouchEvent) => {
    if (grip === undefined) return
    event.preventDefault()
    event.stopPropagation()
    stop()
    if (shown !== undefined) place(shown.box)
  }
  const corner = shown && viewport.project({ space: 'world', x: shown.box.x, y: shown.box.y })
  return (
    <>
      <div
        className="ao-line-pad"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={stop}
        onLostPointerCapture={() => {
          if (grip?.isUp !== true) stop()
        }}
        onPointerLeave={() => {
          if (grip === undefined) setShown(undefined)
        }}
        onTouchEnd={lift}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        {shown === undefined || corner === undefined || isRefusal(corner) ? null : (
          <svg className="ao-place-shown" width="100%" height="100%" aria-hidden="true">
            <g transform={`translate(${corner.x} ${corner.y}) scale(${zoom})`}>
              <Outline kind={kind} {...shown.box} />
            </g>
          </svg>
        )}
      </div>
      <DropLine mark={shown?.mark} viewport={viewport} />
      <Guides viewport={viewport} area={undefined} guides={shown?.guides ?? []} />
    </>
  )
}
function Outline({ kind, width, height }: { readonly kind: Kind | Ready } & Size): ReactNode {
  if (typeof kind !== 'string' || !isPreset(kind)) return <rect width={width} height={height} rx={4} />
  return shapeIn({ preset: kind }, width, height).outlines.map(({ d }, i) => <path key={i} d={d} />)
}

const lineNames = perLanguage(() => ({ line: phrase('Line'), arrow: phrase('Arrow') }) as const)
interface Bar {
  readonly tool: Tool
  /** What the tool puts down, if that is not a kind of its own. */
  readonly ready: Ready | undefined
  readonly touches: boolean
  readonly size: Size
  /** The tool stays out after it was used. */
  readonly keep: Action | undefined
  readonly middle: () => void
  readonly close: () => void
}
/** What is about to be put on the board, for whoever cannot see it at the pointer or has no pointer at all. */
export function PlaceBar({ tool, ready, touches, size, keep, middle, close }: Bar): ReactNode {
  const kind = isKind(tool) ? tool : tool === 'ready' ? ready : undefined,
    name =
      kind === undefined
        ? tool === 'line' || tool === 'arrow'
          ? lineNames[tool]
          : undefined
        : typeof kind === 'string'
          ? nameIn(nameOf(kind))
          : kind.name
  if (name === undefined) return null
  const how =
    kind === undefined
      ? phrase('Drag from one end to the other')
      : isSizable(kind)
        ? touches
          ? phrase('Tap where it goes, or drag its size')
          : phrase('Click where it goes, or drag its size')
        : touches
          ? phrase('Tap where it goes')
          : phrase('Click where it goes')
  return (
    <div className="ao-chosen-place" style={{ width: size.width, height: size.height }}>
      <div className="ao-chosen-bar ao-place-bar" role="toolbar" aria-label={phrase('{name} to add', { name })}>
        <p>
          <strong>{name}</strong> <span>{how}</span>
        </p>
        {kind === undefined ? null : <Press says={phrase('In the middle')} onPress={middle} />}
        {keep === undefined || tool === 'ready' ? null : (
          <IconPress says={keep.says} icon="lock" on={keep.on === true} onPress={keep.run} />
        )}
        <IconPress says={phrase('Put the tool away')} icon="close" onPress={close} />
      </div>
    </div>
  )
}
