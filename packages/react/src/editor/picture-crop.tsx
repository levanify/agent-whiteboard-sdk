import { isRefusal, type Picture, shownPart, type Viewport } from '@agent-whiteboard/engine'
import { type KeyboardEvent, type PointerEvent, type ReactNode, useState } from 'react'
import { Press } from '../controls/press.tsx'
import { perLanguage, phrase } from '../language/phrase.ts'
import type { Point } from './chosen.ts'
import type { WorldFrame } from './frame-properties.tsx'
import {
  alongSides,
  type Cropping,
  cropDragged,
  type Grip,
  type Part,
  pictureDragged,
  wholeOf,
} from './picture-steps.ts'

/** A crop that is going on, on the board and in the panel at once. */
export interface CropControls {
  readonly now: Cropping
  readonly set: (next: Cropping) => void
  readonly keep: () => void
  readonly cancel: () => void
}
interface Pull {
  readonly pointer: number
  readonly grip: Grip | undefined
  readonly from: Point
  readonly start: Cropping
  /** Dots of the picture for each pixel on the screen. */
  readonly scale: number
}
const corners = ['nw', 'ne', 'sw', 'se'] as const satisfies readonly Grip[]
const sides = ['n', 'e', 's', 'w'] as const satisfies readonly Grip[]
const fields = perLanguage(
  () =>
    [
      ['x', phrase('Left')],
      ['y', phrase('Top')],
      ['width', phrase('Width')],
      ['height', phrase('Height')],
    ] as const,
)

interface Hidden {
  readonly picture: Picture
  readonly remove: () => Promise<void>
}
/** Says that a crop only hides, and takes the hidden part away if that is wanted. */
export function HiddenPart({ picture, remove }: Hidden): ReactNode {
  const [removing, setRemoving] = useState(false)
  return (
    <>
      <p className="ao-quiet">
        {picture.type === 'image/gif'
          ? phrase(
              'Everyone who opens this board can still get the part that you hid. Once removed, it is left only in the history and in earlier copies. A moving picture stands still then.',
            )
          : phrase(
              'Everyone who opens this board can still get the part that you hid. Once removed, it is left only in the history and in earlier copies.',
            )}
      </p>
      <div className="ao-sides">
        <Press
          says={removing ? phrase('Removing') : phrase('Remove hidden part')}
          look="plain"
          off={removing}
          onPress={() => {
            setRemoving(true)
            void remove().finally(() => setRemoving(false))
          }}
        />
      </div>
    </>
  )
}

const source = ({ type, data }: Picture): string => `data:${type};base64,${data}`
/** Follows a pointer from where it was pressed. */
function usePull(pulled: (pull: Pull, by: Point) => void) {
  const [pull, setPull] = useState<Pull>()
  return (start: Cropping, scaleOf: (pressed: HTMLElement) => number, grip?: Grip) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (!event.isPrimary || event.button !== 0) return
      event.stopPropagation()
      event.currentTarget.setPointerCapture(event.pointerId)
      const scale = scaleOf(event.currentTarget)
      if (!(scale > 0)) return
      setPull({ pointer: event.pointerId, grip, from: { x: event.clientX, y: event.clientY }, start, scale })
    },
    onPointerMove: (event: PointerEvent) => {
      if (pull?.pointer !== event.pointerId) return
      event.stopPropagation()
      pulled(pull, { x: event.clientX - pull.from.x, y: event.clientY - pull.from.y })
    },
    onPointerUp: (event: PointerEvent) => {
      if (pull !== undefined) event.stopPropagation()
      setPull(undefined)
    },
    onPointerCancel: () => setPull(undefined),
  })
}
const times = ({ x, y }: Point, by: number): Point => ({ x: x * by, y: y * by })

/** The whole picture in the panel with a box over the part to keep, and that part in numbers. */
export function PictureCrop({ now, set, keep, cancel }: CropControls): ReactNode {
  const { picture } = now,
    { across, down } = picture,
    whole = wholeOf(picture)
  // Numbers that make no sense stay here until they do, and the board shows the last ones that did.
  const [typed, setTyped] = useState<Part>()
  const part = typed ?? now.part,
    isWhole = part.width === across && part.height === down
  const change = (next: Part) => {
    const isInside =
      Object.values(next).every(Number.isSafeInteger) &&
      next.x >= 0 &&
      next.y >= 0 &&
      next.width > 0 &&
      next.height > 0 &&
      next.x + next.width <= across &&
      next.y + next.height <= down
    setTyped(isInside ? undefined : next)
    if (isInside) set({ ...now, part: next })
  }
  const grips = usePull(({ start, grip, scale }, by) => change(cropDragged(start.part, grip, times(by, scale), whole)))
  const scaleOf = (pressed: HTMLElement) => across / (pressed.closest('.ao-crop')?.getBoundingClientRect().width ?? 0)
  const share = (dots: number, of: number) => `${(100 * dots) / of}%`
  return (
    <form
      className="ao-panel-part"
      aria-label={phrase('Crop picture')}
      onSubmit={(event) => {
        event.preventDefault()
        if (typed === undefined) keep()
      }}
    >
      <div className="ao-crop" style={{ aspectRatio: `${across} / ${down}` }}>
        <img alt="" draggable={false} src={source(picture)} />
        <div
          className="ao-crop-part"
          style={{
            left: share(now.part.x, across),
            top: share(now.part.y, down),
            width: share(now.part.width, across),
            height: share(now.part.height, down),
          }}
          {...grips(now, scaleOf)}
        >
          {corners.map((corner) => (
            <span key={corner} className="ao-board-corner" data-corner={corner} {...grips(now, scaleOf, corner)} />
          ))}
        </div>
      </div>
      <div className="ao-pair">
        {fields.map(([name, says]) => (
          <label key={name} className="ao-field">
            {says}
            <input
              type="number"
              className="ao-input"
              step={1}
              value={Number.isNaN(part[name]) ? '' : part[name]}
              onChange={(event) => change({ ...part, [name]: event.currentTarget.valueAsNumber })}
            />
          </label>
        ))}
      </div>
      {typed === undefined ? null : (
        <p className="ao-wrong">
          {phrase('Stay inside the picture, which is {across} by {down} dots.', { across, down })}
        </p>
      )}
      <p className="ao-quiet">{phrase('What you hide stays on the board. You can remove it after you crop.')}</p>
      <div className="ao-panel-buttons">
        <Press says={phrase('Cancel')} onPress={cancel} />
        <Press says={phrase('Whole picture')} off={isWhole} onPress={() => change(whole)} />
        <button type="submit" className="ao-press" data-look="main" disabled={typed !== undefined}>
          {phrase('Crop')}
        </button>
      </div>
    </form>
  )
}

interface OnBoard extends CropControls {
  readonly frame: WorldFrame
  readonly viewport: Viewport
}
const names = perLanguage(
  () => ({ n: phrase('Top'), e: phrase('Right'), s: phrase('Bottom'), w: phrase('Left') }) as const,
)
const flipped = { n: 's', s: 'n', e: 'w', w: 'e' } as const
const arrows: Readonly<Partial<Record<string, Point>>> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
}
/** The picture on the board itself while it is cropped, with what the crop hides behind it. */
export function CropOnBoard({ frame, viewport, now, set, keep, cancel }: OnBoard): ReactNode {
  const { zoom } = viewport.camera,
    at = viewport.project({ space: 'world', x: frame.x, y: frame.y }),
    { picture, part, moved } = now,
    from = shownPart(picture),
    // Pixels for each dot of the picture.
    dot = (frame.width * zoom) / from.width
  const change = (start: Cropping, grip: Grip | undefined, by: Point) =>
    set(
      grip === undefined
        ? pictureDragged(start, by)
        : { ...start, part: cropDragged(start.part, grip, by, wholeOf(picture)) },
    )
  const grips = usePull(({ start, grip, scale }, by) => change(start, grip, times(alongSides(frame, by), scale)))
  const pullOf = (grip?: Grip) => grips(now, () => 1 / dot, grip)
  if (isRefusal(at)) return null
  const { flipX, flipY, degrees } = frame.style ?? {},
    step = Math.max(1, Math.round(Math.max(picture.across, picture.down) / 100))
  const press = (event: KeyboardEvent, grip?: Grip) => {
    const way = arrows[event.key]
    // The board does nothing else meanwhile, but Tab still goes on to the next part of the page.
    event.stopPropagation()
    if (event.key === 'Tab') return
    if (event.key === 'Enter') keep()
    else if (event.key === 'Escape') cancel()
    else if (way !== undefined) change(now, grip, times(alongSides(frame, way), event.shiftKey ? 10 * step : step))
    else return
    event.preventDefault()
  }
  /** The side that people see, also in a flipped picture. */
  const sideOf = (grip: (typeof sides)[number]) =>
    names[(grip === 'n' || grip === 's' ? flipY : flipX) === true ? flipped[grip] : grip]
  const image = (x: number, y: number) => (
    <img
      alt=""
      draggable={false}
      src={source(picture)}
      style={{ left: x * dot, top: y * dot, width: picture.across * dot, height: picture.down * dot }}
    />
  )
  return (
    <div
      className="ao-cropping"
      role="group"
      aria-label={phrase('Crop the picture')}
      aria-description={phrase(
        'Arrow keys move the picture behind its frame. Tab goes to the sides. Enter keeps the crop, Escape cancels it.',
      )}
      // The keys come here at once, without a press on it first.
      // biome-ignore lint/a11y/noNoninteractiveTabindex: arrow keys move the picture
      tabIndex={0}
      ref={focusOnce}
      style={{
        ...{ left: at.x, top: at.y, width: frame.width * zoom, height: frame.height * zoom },
        transform: `rotate(${degrees ?? 0}deg) scale(${flipX === true ? -1 : 1}, ${flipY === true ? -1 : 1})`,
      }}
      onKeyDown={press}
      // The board would take the focus, and Enter with it.
      onMouseDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => {
        event.stopPropagation()
        keep()
      }}
      {...pullOf()}
    >
      {image(moved.x - from.x, moved.y - from.y)}
      <div
        className="ao-cropping-part"
        style={{
          left: (moved.x + part.x - from.x) * dot,
          top: (moved.y + part.y - from.y) * dot,
          width: part.width * dot,
          height: part.height * dot,
        }}
      >
        <div>{image(-part.x, -part.y)}</div>
        {sides.map((side) => (
          <button
            key={side}
            type="button"
            className="ao-cropping-side"
            data-side={side}
            aria-label={phrase('{side} side of the crop', { side: sideOf(side) })}
            onKeyDown={(event) => press(event, side)}
            {...pullOf(side)}
          />
        ))}
        {corners.map((corner) => (
          <span key={corner} className="ao-board-corner" data-corner={corner} {...pullOf(corner)} />
        ))}
      </div>
    </div>
  )
}
const focusOnce = (element: HTMLElement | null): void => element?.focus({ preventScroll: true })
/** For fingers, which have no Enter and no Escape. */
export function CropBar({ size, keep, cancel }: Pick<CropControls, 'keep' | 'cancel'> & Sized): ReactNode {
  return (
    <div className="ao-chosen-place" style={{ width: size.width, height: size.height }}>
      <div className="ao-chosen-bar" role="toolbar" aria-label={phrase('The crop')}>
        <Press says={phrase('Cancel')} onPress={cancel} />
        <Press says={phrase('Crop')} look="main" onPress={keep} />
      </div>
    </div>
  )
}
interface Sized {
  readonly size: { readonly width: number; readonly height: number }
}
