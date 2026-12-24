import {
  atLeast,
  type BoardReader,
  boards,
  type Connector,
  type FileHost,
  type FileView,
  type FontBook,
  isRefusal,
  type Refusal,
  type SpatialIndex,
  scene,
  spatialIndex,
  type Viewport,
  viewport,
} from '@agent-whiteboard/engine'
import { type KeyboardEvent, type PointerEvent, type ReactNode, useId, useState } from 'react'
import { watchSize } from '../controls/hooks/frames.ts'
import { pointIn, scrolledTo } from '../controls/hooks/place.ts'
import { useRead } from '../controls/hooks/use-file.ts'
import { usePart } from '../controls/hooks/use-part.ts'
import { CommentPins, type Pin } from './comments.tsx'
import { ConnectorLayer } from './connectors.tsx'
import { FrameFace } from './frame-face.tsx'
import { type Controls, middle, type WorldFrame } from './frame-properties.tsx'
import { InkPad } from './ink-pad.tsx'
import type { Brush } from './media-controls.tsx'
import { MindMaps } from './mind-map.tsx'
import { Properties, type Tab } from './properties.tsx'
import { LabelField, Selection } from './selection.tsx'
import { adding, deleting, type Kind } from './steps.ts'
import { Toolbar } from './toolbar.tsx'

type Host = FileHost<BoardReader>
interface Position {
  readonly x: number
  readonly y: number
}
interface Drag extends Position {
  readonly pointer: number
  readonly frame: WorldFrame | undefined
  readonly start: Viewport
  readonly revision: number
}
interface Editor {
  readonly fonts: FontBook
  readonly host: Host
}
interface Canvas extends Editor {
  readonly view: FileView<BoardReader>
  readonly frames: readonly WorldFrame[]
  readonly edges: readonly Connector[]
  readonly pins: readonly Pin[]
  readonly byId: ReadonlyMap<string, WorldFrame>
  readonly blocked: ReadonlySet<string>
  readonly index: SpatialIndex
}

const paintBoxes = (frames: ReturnType<typeof scene>) =>
  frames.flatMap(({ id, paint }) =>
    paint === null
      ? []
      : [{ id, x: paint.left, y: paint.top, width: paint.right - paint.left, height: paint.bottom - paint.top }],
  )
const zoomWithin = (zoom: number): number => Math.max(1 / 64, Math.min(64, zoom))

export function BoardEditor(props: Editor): ReactNode {
  // The reader is one object that changes in place, so all that is drawn is read here, each time it changes.
  const { view, frames, edges, pins } = useRead(props.host, (view) => ({
    view,
    frames: scene(view.reader),
    edges: Array.from(view.reader.edges.values()),
    pins: boards.discussions(view.reader),
  }))
  const byId = new Map<string, WorldFrame>(),
    blocked = new Set<string>()
  for (const frame of frames) {
    byId.set(frame.id, frame)
    if (frame.parent !== null && (byId.get(frame.parent)?.locked === true || blocked.has(frame.parent)))
      blocked.add(frame.id)
  }
  const index = spatialIndex(paintBoxes(frames))
  if (isRefusal(index)) return <p role="alert">{index.message}</p>
  return (
    <FrameCanvas
      key={view.goTo?.turn ?? 0}
      {...props}
      view={view}
      frames={frames}
      edges={edges}
      pins={isRefusal(pins) ? [] : pins}
      byId={byId}
      blocked={blocked}
      index={index}
    />
  )
}

/** Where to look from to see the whole board, or nothing if it is empty. */
function fitted(host: Canvas['host'], size: { readonly width: number; readonly height: number }, most: number) {
  const boxes = paintBoxes(scene(host.view().reader))
  if (boxes.length === 0) return undefined
  const left = Math.min(...boxes.map((box) => box.x)),
    top = Math.min(...boxes.map((box) => box.y)),
    right = Math.max(...boxes.map((box) => box.x + box.width)),
    bottom = Math.max(...boxes.map((box) => box.y + box.height))
  return {
    center: { x: (left + right) / 2, y: (top + bottom) / 2 },
    zoom: zoomWithin(Math.min((size.width - 80) / (right - left), (size.height - 80) / (bottom - top), most)),
  }
}

function FrameCanvas(props: Canvas): ReactNode {
  const { host, fonts, view, frames, edges, pins, byId, blocked, index } = props
  const destination = view.goTo?.place.split('/')[0]
  const faces = usePart({ follow: (_part, notify) => fonts.whenLate(notify) }, 'fonts', () => fonts.arrived)
  const [selected, setSelected] = useState<string | undefined>(destination)
  const canvas = useId()
  const [position, setPosition] = useState(() => ({
    center: middle(byId.get(edges.find((e) => e.id === destination)?.from.id ?? destination ?? '') ?? frames[0]),
    zoom: 1,
  }))
  const [brush, ink] = useState<Brush>()
  const [presenting, setPresenting] = useState(false)
  const [writing, setWriting] = useState<string>()
  const [panel, setPanel] = useState(true),
    [tab, setTab] = useState<Tab>('properties')
  const [size, setSize] = useState({ width: 1, height: 1 }),
    [issue, setIssue] = useState<string>(),
    [drag, setDrag] = useState<Drag>(),
    [preview, setPreview] = useState<ReturnType<typeof scene>>()
  const [measure] = useState(() => (box: HTMLDivElement | null) => {
    if (box === null) return undefined
    // A board opens with all of it in sight, unless a link names a place on it.
    let isOpening = destination === undefined
    const read = () => {
      const { width, height } = scrolledTo(box)
      if (width <= 0 || height <= 0) return
      setSize((old) => (old.width === width && old.height === height ? old : { width, height }))
      if (isOpening) setPosition((old) => fitted(host, { width, height }, 1) ?? old)
      isOpening = false
    }
    // React listens passively, and then the browser would zoom the page as well.
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const { width, height } = scrolledTo(box),
        lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1
      setPosition((old) => {
        const now = viewport({ ...old, width, height })
        if (isRefusal(now)) return old
        const next =
          event.ctrlKey || event.metaKey
            ? now.zoomAt(
                { ...pointIn(box, event), space: 'pixel' },
                zoomWithin(old.zoom * Math.exp((-event.deltaY * lines) / 300)),
              )
            : now.pan({ space: 'pixel', x: -event.deltaX * lines, y: -event.deltaY * lines })
        return isRefusal(next) ? old : { center: next.camera.center, zoom: next.camera.zoom }
      })
    }
    read()
    box.addEventListener('wheel', wheel, { passive: false })
    const stop = watchSize(box, read)
    return () => {
      box.removeEventListener('wheel', wheel)
      stop()
    }
  })
  const current = viewport({ ...position, ...size })
  if (isRefusal(current)) return <p role="alert">{current.message}</p>
  const { zoom, center } = current.camera,
    active = byId.get(selected ?? '')
  const can: Controls['can'] = () => !presenting && view.closed === undefined && atLeast(view.role, 'editor')
  const send: Controls['send'] = (edits, message, since) => {
    if (!edits.every(({ edit }) => can(edit))) return false
    const failure = host.edit(edits, message, since)
    setIssue(failure?.refusal.message)
    return failure === undefined
  }
  const select = (id: string | undefined, recenter = false) => {
    setSelected(id)
    setIssue(undefined)
    if (id !== undefined) host.here(id)
    const frame = byId.get(edges.find((e) => e.id === id)?.from.id ?? id ?? '')
    if (recenter && frame !== undefined) setPosition({ center: middle(frame), zoom })
  }
  const navigate = (next: Viewport | Refusal) => {
    if (isRefusal(next)) setIssue(next.message)
    else setPosition({ center: next.camera.center, zoom: next.camera.zoom })
  }
  const scale = (factor: number) =>
    navigate(current.zoomAt({ x: size.width / 2, y: size.height / 2, space: 'pixel' }, zoomWithin(zoom * factor)))
  const fit = () => setPosition((old) => fitted(host, size, 1.5) ?? old)
  const add = (kind: Kind, at?: Position) => {
    const { id, edits } = adding(kind, at ?? center, at === undefined ? frames : [])
    if (!send(edits, `Add ${kind === 'mindMap' ? 'mind map' : kind}`)) return
    select(id)
    setTab('properties')
    const made = edits.find((edit) => edit.edit === 'addFrame')
    if (at === undefined && made !== undefined)
      setPosition({ center: { x: made.x + made.width / 2, y: made.y + made.height / 2 }, zoom })
    if (kind === 'box' || kind === 'note' || kind === 'diamond') setWriting(id)
  }
  const free = (frame: WorldFrame | undefined): frame is WorldFrame =>
    frame !== undefined && !frame.locked && !blocked.has(frame.id)
  const remove = () => {
    if (selected === undefined || (active !== undefined && !free(active))) return
    const edits = deleting(host.view().reader, selected)
    if (edits.length > 0 && send(edits, active === undefined ? 'Delete connector' : 'Delete frame')) {
      setSelected(undefined)
      // The focus went with what was deleted. Without it the next key, such as undo, would reach nobody.
      document.getElementById(canvas)?.focus({ preventScroll: true })
    }
  }
  const worldAt = (event: { readonly clientX: number; readonly clientY: number }, box: Element) => {
    const world = current.unproject({ ...pointIn(box, event), space: 'pixel' })
    return isRefusal(world) ? center : { x: world.x, y: world.y }
  }
  const frameAt = ({ x, y }: Position) =>
    frames.findLast((f) => x >= f.x && x <= f.x + f.width && y >= f.y && y <= f.y + f.height && !omitted.has(f.id))
  const begin = (event: PointerEvent, frame?: WorldFrame) => {
    if (!event.isPrimary || event.button !== 0) return
    event.stopPropagation()
    if (!presenting) select(frame?.id)
    const isMoved = frame !== undefined && can('moveFrame') && free(frame)
    if (frame !== undefined && !isMoved && !presenting) return
    setDrag({
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      start: current,
      revision: view.revision,
      frame: isMoved ? frame : undefined,
    })
  }
  const cancel = () => {
    setDrag(undefined)
    setPreview(undefined)
  }
  const move = (event: PointerEvent, done: boolean): void => {
    if (!drag || event.pointerId !== drag.pointer) return
    const x = event.clientX - drag.x,
      y = event.clientY - drag.y
    if (done) cancel()
    const item = drag.frame
    if (item === undefined) navigate(drag.start.pan({ space: 'pixel', x, y }))
    else {
      const target = {
        id: item.id,
        x: Math.round(item.x + x / drag.start.camera.zoom),
        y: Math.round(item.y + y / drag.start.camera.zoom),
      }
      if (!done) setPreview(scene(host.view().reader, target))
      else if (x !== 0 || y !== 0) send([{ edit: 'moveFrame', ...target }], 'Move frame', drag.revision)
    }
  }
  const nudges: Readonly<Record<string, Position>> = {
    ArrowLeft: { x: -1, y: 0 },
    ArrowRight: { x: 1, y: 0 },
    ArrowUp: { x: 0, y: -1 },
    ArrowDown: { x: 0, y: 1 },
  }
  const press = (event: KeyboardEvent) => {
    if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select') !== null) return
    const isCommand = event.ctrlKey || event.metaKey,
      nudge = nudges[event.key]
    if (isCommand && event.key.toLowerCase() === 'z' && can('moveFrame'))
      void (event.shiftKey ? host.redo() : host.undo())
    else if (isCommand) return
    else if (event.key === 'Delete' || event.key === 'Backspace') remove()
    else if (event.key === 'Escape') {
      if (presenting) setPresenting(false)
      else if (brush !== undefined) ink(undefined)
      else select(undefined)
    } else if (event.key === 'F2' && free(active) && can('renameFrame')) setWriting(active.id)
    else if (nudge !== undefined && free(active)) {
      const by = event.shiftKey ? 20 : 2
      send([{ edit: 'moveFrame', id: active.id, x: active.x + nudge.x * by, y: active.y + nudge.y * by }], 'Move frame')
    } else return
    event.preventDefault()
  }
  const omitted = new Set<string>()
  if (presenting)
    for (const frame of frames)
      if (frame.hidden || (frame.parent !== null && omitted.has(frame.parent))) omitted.add(frame.id)
  const moving = preview
  const displayed = moving === undefined ? byId : new Map<string, WorldFrame>(moving.map((frame) => [frame.id, frame]))
  const { region } = current
  const visible =
    moving === undefined
      ? index.visible(current)
      : paintBoxes(moving).filter(
          ({ x, y, width, height }) =>
            x <= region.right && x + width >= region.left && y <= region.bottom && y + height >= region.top,
        )
  const written = byId.get(writing ?? '')
  const others = view.people.filter((person) => person.id !== view.me?.id)
  const zero = current.project({ space: 'world', x: 0, y: 0 })
  return (
    <div className="ao ao-board" onKeyDown={press}>
      <Toolbar
        host={host}
        view={view}
        can={can}
        send={send}
        center={center}
        zoom={zoom}
        brush={brush}
        presenting={presenting}
        panel={panel}
        add={add}
        ink={ink}
        issue={setIssue}
        scale={scale}
        resetZoom={() => setPosition({ center, zoom: 1 })}
        fit={fit}
        present={() => {
          setPresenting(!presenting)
          setSelected(undefined)
        }}
        togglePanel={() => setPanel(!panel)}
      />
      {issue === undefined ? null : (
        <p className="ao-wrong" role="alert">
          {issue}
        </p>
      )}
      <div className="ao-board-middle">
        <div
          ref={measure}
          id={canvas}
          role="region"
          aria-label="Board canvas"
          className="ao-board-canvas"
          tabIndex={0}
          style={isRefusal(zero) ? {} : { backgroundPosition: `${zero.x}px ${zero.y}px` }}
          onPointerDownCapture={(event) => {
            if (event.isPrimary && event.button === 0) event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerDown={(event) => begin(event)}
          onPointerMove={(event) => move(event, false)}
          onPointerUp={(event) => move(event, true)}
          onDoubleClick={(event) => {
            if (!can('addFrame')) return
            const world = worldAt(event, event.currentTarget)
            if (active === undefined) {
              if (selected === undefined) add('note', world)
            } else if (free(active) && active.artwork === undefined && active.matrix === undefined)
              setWriting(active.id)
          }}
          onPointerCancel={(event) => {
            if (event.pointerId === drag?.pointer) cancel()
          }}
          onLostPointerCapture={(event) => {
            if (event.pointerId === drag?.pointer) cancel()
          }}
        >
          {frames.length === 0 ? (
            <p className="ao-board-empty">
              {can('addFrame') ? 'Double-click anywhere to start your board.' : 'This board is empty.'}
            </p>
          ) : null}
          {visible.map(({ id, x, y, width, height }) => {
            if (omitted.has(id) || id === writing) return null
            const item = displayed.get(id),
              at = current.project({ space: 'world', x, y })
            if (item === undefined || isRefusal(at)) return null
            return (
              <FrameFace
                key={id}
                item={item}
                x={x}
                y={y}
                left={at.x}
                top={at.y}
                width={width}
                height={height}
                zoom={zoom}
                selected={id === active?.id}
                fonts={fonts}
                faces={faces}
                begin={begin}
                select={(frame) => select(frame.id)}
              />
            )
          })}
          <MindMaps frames={moving ?? frames} omitted={omitted} viewport={current} />
          <ConnectorLayer
            frames={moving ?? frames}
            edges={edges}
            omitted={omitted}
            viewport={current}
            chosen={selected}
            choose={presenting ? undefined : select}
          />
          {others.map(({ connection, name, place }) => {
            const frame = displayed.get(place ?? ''),
              at = frame === undefined ? undefined : current.project({ space: 'world', x: frame.x, y: frame.y })
            if (at === undefined || isRefusal(at)) return null
            return (
              <span key={connection} className="ao-board-other" style={{ left: at.x, top: at.y }}>
                {name}
              </span>
            )
          })}
          {presenting ? null : (
            <CommentPins
              pins={pins}
              viewport={current}
              open={(id) => {
                select(id)
                setTab('comments')
                setPanel(true)
              }}
            />
          )}
          {free(active) &&
          can('resizeFrame') &&
          moving === undefined &&
          written === undefined &&
          brush === undefined ? (
            <Selection
              key={active.id}
              frame={active}
              viewport={current}
              revision={view.revision}
              frameAt={frameAt}
              select={select}
              can={can}
              send={send}
            />
          ) : null}
          {written === undefined ? null : (
            <LabelField
              key={written.id}
              frame={written}
              viewport={current}
              done={(label) => {
                setWriting(undefined)
                if (label !== undefined && label !== written.label)
                  send([{ edit: 'renameFrame', id: written.id, label }], 'Write on a frame')
              }}
            />
          )}
          {brush !== undefined && can('drawStroke') ? (
            <InkPad
              brush={brush}
              revision={view.revision}
              viewport={current}
              send={send}
              finish={(message) => {
                if (message !== undefined) setIssue(message)
              }}
            />
          ) : null}
        </div>
        {panel && !presenting ? (
          <Properties
            host={host}
            view={view}
            frames={frames}
            edges={edges}
            comments={pins.map((pin) => pin.comment)}
            blocked={blocked}
            active={active}
            chosen={selected}
            tab={tab}
            show={setTab}
            can={can}
            send={send}
            select={select}
            remove={remove}
            issue={setIssue}
          />
        ) : null}
      </div>
    </div>
  )
}
