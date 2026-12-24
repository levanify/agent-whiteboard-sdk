import {
  type BoardReader,
  deletionOf,
  eraser,
  type FileHost,
  frameInWorld,
  highlighterOpacity,
  isRefusal,
  mirror,
  recognise,
  type Sample,
  segments,
  type Viewport,
} from '@agent-whiteboard/engine'
import { type PointerEvent, type ReactNode, useRef, useState } from 'react'
import { pointIn } from '../controls/hooks/place.ts'
import type { Controls } from './frame-properties.tsx'
import type { Grounds } from './line-ends.tsx'
import { onCanvas, paperUnder, schemeOn } from './on-canvas.ts'
import { type Brush, penOf } from './pens.ts'
import { shapeSteps } from './shape-steps.ts'

interface Point {
  readonly x: number
  readonly y: number
}
interface Gesture {
  readonly pointer: number
  readonly revision: number
  readonly samples: readonly Sample[]
  /** While erasing, the strokes passed over so far, and what finds more of them. */
  readonly rubs?: { readonly gone: ReadonlySet<string>; readonly under: ReturnType<typeof eraser> }
}
interface Options extends Grounds {
  /** The press that brought the pen out. The line begins with it. */
  readonly first: globalThis.PointerEvent | undefined
  readonly begun: () => void
  readonly host: FileHost<BoardReader>
  readonly brush: Brush
  readonly change: (brush: Brush) => void
  readonly viewport: Viewport
  readonly revision: number
  readonly send: Controls['send']
  readonly finish: (issue?: string) => void
}
const mostSamples = 4096,
  eraserSize = 8,
  leastShape = 24,
  stylusEraser = 5

/** Adds a point of the pointer, unless it is too close to the last one to matter. */
function extended(samples: readonly Sample[], at: Point, force: number | undefined, zoom: number): readonly Sample[] {
  const last = samples.at(-1)
  if (last !== undefined && Math.hypot(at.x - last.x, at.y - last.y) * zoom < 1.5) return samples
  // A stylus reports pressure with noise. Small steps of a running mean keep the line even.
  const eased = force === undefined ? 1 : 0.6 * (last?.pressure ?? force) + 0.4 * force,
    pressure = Math.max(0.05, Math.min(1, Math.round(eased * 20) / 20))
  const kept = samples.length < mostSamples - 1 ? samples : samples.filter((_, index) => index % 2 === 0)
  return [...kept, { ...at, pressure }]
}
export function InkPad(props: Options): ReactNode {
  const { host, brush, change, viewport, revision, send, finish } = props
  // More than one move can come before the next render, so the gesture itself is not in state.
  const gesture = useRef<Gesture>(undefined)
  const [shown, show] = useState<Gesture>()
  const [take] = useState(() => (pad: HTMLDivElement | null) => {
    const { first, begun } = props
    if (pad === null || first === undefined) return
    begun()
    pad.dispatchEvent(new window.PointerEvent('pointerdown', first))
  })
  const { zoom } = viewport.camera,
    pen = penOf(brush)
  const hold = (next: Gesture | undefined) => {
    gesture.current = next
    show(next)
  }
  const follow = (event: PointerEvent, now: Gesture): Gesture => {
    const between = event.nativeEvent.getCoalescedEvents?.() ?? []
    let { samples, rubs } = now
    for (const part of between.length > 0 ? between : [event.nativeEvent]) {
      const world = viewport.unproject({ ...pointIn(event.currentTarget, part), space: 'pixel' })
      if (isRefusal(world)) continue
      const at = { x: world.x, y: world.y }
      if (rubs !== undefined) {
        const found = rubs.under(samples.at(-1) ?? at, at, eraserSize / zoom)
        if (found.some((id) => rubs?.gone.has(id) === false))
          rubs = { ...rubs, gone: new Set([...rubs.gone, ...found]) }
        samples = [{ ...at, pressure: 1 }]
      } else {
        const force =
          part.pointerType === 'pen' && !pen.highlighter ? Math.min(1, 0.25 + part.pressure * 0.9) : undefined
        samples = extended(samples, at, force, zoom)
      }
    }
    return { ...now, samples, ...(rubs === undefined ? {} : { rubs }) }
  }
  const begin = (event: PointerEvent) => {
    if (event.pointerType === 'touch' && brush.stylus) return
    const erases = brush.erases || event.button === stylusEraser
    if (event.button !== 0 && !erases) return
    event.stopPropagation()
    if (!event.isPrimary) return
    if (event.pointerType === 'pen' && !brush.stylus) change({ ...brush, stylus: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    hold(
      follow(event, {
        pointer: event.pointerId,
        revision,
        samples: [],
        ...(erases ? { rubs: { gone: new Set<string>(), under: eraser(host.view().reader) } } : {}),
      }),
    )
  }
  const move = (event: PointerEvent) => {
    const now = gesture.current
    if (now?.pointer !== event.pointerId) return
    event.stopPropagation()
    hold(follow(event, now))
  }
  const end = (event: PointerEvent) => {
    const now = gesture.current
    if (now?.pointer !== event.pointerId) return
    event.stopPropagation()
    const { samples, rubs, revision: since } = follow(event, now)
    hold(undefined)
    const { reader } = host.view()
    if (rubs !== undefined) {
      const edits = deletionOf(reader, ...rubs.gone)
      if (edits.length > 0) send(edits, 'Erase')
      return finish()
    }
    const first = samples[0]
    if (first === undefined) return finish()
    const isLarge = samples.some((at) => Math.hypot(at.x - first.x, at.y - first.y) * zoom >= leastShape)
    const found = brush.shapes && !pen.highlighter && isLarge ? recognise(samples) : undefined
    if (found !== undefined) {
      send(shapeSteps(found, pen, props, zoom, host.view().reader.theme), `Draw ${found.kind}`, since)
      return finish()
    }
    const { colour, width, highlighter } = pen
    // A tap leaves a dot. A stroke needs two points, so the second one is next to the first.
    const dot = samples.length > 1 ? [] : [{ ...first, x: first.x + 0.1 / zoom }]
    send(
      [
        {
          edit: 'drawStroke',
          colour,
          width,
          smooth: true,
          ...(highlighter ? { highlighter } : {}),
          samples: [...samples, ...dot],
        },
      ],
      highlighter ? 'Highlight' : 'Draw',
      since,
    )
    finish()
  }
  const stop = (event: PointerEvent) => {
    if (gesture.current?.pointer === event.pointerId) hold(undefined)
  }
  return (
    <div
      ref={take}
      className="ao-board-pad"
      data-erases={brush.erases ? 'yes' : undefined}
      onPointerDown={begin}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      {shown === undefined ? null : (
        <svg width="100%" height="100%" aria-hidden="true">
          {shown.rubs === undefined ? (
            <Wet samples={shown.samples} brush={brush} frames={props.frames} viewport={viewport} />
          ) : (
            [...shown.rubs.gone].map((id) => <Faded key={id} id={id} host={host} viewport={viewport} />)
          )}
        </svg>
      )}
    </div>
  )
}
/** The stroke that is being drawn, as it will look when it is on the board. */
function Wet({
  samples,
  brush,
  frames,
  viewport,
}: {
  readonly samples: readonly Sample[]
  readonly brush: Brush
  readonly frames: Grounds['frames']
  readonly viewport: Viewport
}): ReactNode {
  const { colour, width, highlighter } = penOf(brush),
    first = samples[0],
    at = first === undefined ? undefined : viewport.project({ space: 'world', x: first.x, y: first.y })
  if (first === undefined || at === undefined || isRefusal(at)) return null
  const local = samples.map((sample) => ({ ...sample, x: sample.x - first.x, y: sample.y - first.y }))
  return (
    <g
      transform={`translate(${at.x} ${at.y}) scale(${viewport.camera.zoom})`}
      opacity={highlighter ? highlighterOpacity : 1}
      style={schemeOn(paperUnder(frames)({ x: first.x, y: first.y, width: 0, height: 0 }))}
    >
      {segments(local, width, colour, true).map(({ path, stroke }, key) => (
        <path key={key} d={path} stroke={onCanvas(stroke.colour)} strokeWidth={stroke.width} />
      ))}
    </g>
  )
}
/** A stroke that goes when the eraser is lifted. */
function Faded({
  id,
  host,
  viewport,
}: {
  readonly id: string
  readonly host: FileHost<BoardReader>
  readonly viewport: Viewport
}): ReactNode {
  const item = frameInWorld(host.view().reader, id),
    at = item === undefined ? undefined : viewport.project({ space: 'world', x: item.x, y: item.y })
  if (item?.artwork?.kind !== 'ink' || at === undefined || isRefusal(at)) return null
  const { samples, width, smooth } = item.artwork
  return (
    <g
      className="ao-board-faded"
      transform={`translate(${at.x} ${at.y}) scale(${viewport.camera.zoom}) rotate(${item.style?.degrees ?? 0} ${item.width / 2} ${item.height / 2}) ${mirror(item) ?? ''}`}
    >
      {segments(samples, width + 1, 'var(--desk)', smooth).map(({ path, stroke }, key) => (
        <path key={key} d={path} stroke={stroke.colour} strokeWidth={stroke.width} />
      ))}
    </g>
  )
}
