import { type BoardReader, type FileHost, type FileView, type FontBook, type Refusal, type SpatialIndex, type Viewport, atLeast, isRefusal, scene, spatialIndex, viewport } from '@agent-whiteboard/engine'
import { DiagramControls } from './diagrams.tsx'
import { FrameFace } from './frame-face.tsx'
import { AddMedia, SelectedMedia, type Brush } from './media-controls.tsx'
import { ConnectorLayer, ConnectorControls } from './connectors.tsx'
import { MindMaps } from './mind-map.tsx'
import { InkPad } from './ink-pad.tsx'
import { useState, type ReactNode, type PointerEvent } from 'react'
import { IconPress, Press } from '../controls/press.tsx'
import { pointIn, scrolledTo } from '../controls/hooks/place.ts'
import { useRead } from '../controls/hooks/use-file.ts'
import { usePart } from '../controls/hooks/use-part.ts'
import { watchSize } from '../controls/hooks/frames.ts'
import { LayerControls } from './layer-controls.tsx'
import { LayoutControls } from './layout-controls.tsx'
import { LaneControls } from './lane-controls.tsx'
import { FrameProperties, middle, newFrame, type Controls, type WorldFrame } from './frame-properties.tsx'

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
  readonly sessions?: (center: Position, revision: number, active: string | undefined) => ReactNode
  readonly template?: (tags: readonly string[] | undefined) => ReactNode
  readonly download?: (roots: readonly WorldFrame[], current: string | undefined, revision: number) => ReactNode
}
interface Canvas extends Editor {
  readonly tags: readonly string[] | undefined
  readonly view: FileView<BoardReader>
  readonly frames: readonly WorldFrame[]
  readonly byId: ReadonlyMap<string, WorldFrame>
  readonly blocked: ReadonlySet<string>
  readonly index: SpatialIndex
}

function paintBoxes(frames: ReturnType<typeof scene>) {
  return frames.flatMap(({ id, paint }) =>
    paint === null
      ? []
      : [{ id, x: paint.left, y: paint.top, width: paint.right - paint.left, height: paint.bottom - paint.top }],
  )
}

export function BoardEditor(props: Editor): ReactNode {
  const { host } = props
  const { view, frames, tags } = useRead(host, (view) => ({
    view,
    frames: scene(view.reader),
    tags: view.reader.template?.tags,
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
      tags={tags}
      view={view}
      frames={frames}
      byId={byId}
      blocked={blocked}
      index={index}
    />
  )
}

function FrameCanvas(props: Canvas): ReactNode {
  const { host, fonts, view, frames, byId, blocked, index, download, template, tags } = props
  const destination = view.goTo?.place.split('/')[0]
  const edges = useRead(host, (snapshot) => Array.from(snapshot.reader.edges.values()))
  const edge = edges.find((e) => e.id === destination)
  const initial = byId.get(edge?.from.id ?? destination ?? '') ?? frames[0]
  const faces = usePart({ follow: (_part, notify) => fonts.whenLate(notify) }, 'fonts', () => fonts.arrived)
  const [selected, setSelected] = useState(() => initial?.id),
    [position, setPosition] = useState(() => ({ center: middle(initial), zoom: 1 }))
  const [brush, ink] = useState<Brush>()
  const [presenting, setPresenting] = useState(false)
  const [size, setSize] = useState({ width: 1, height: 1 }),
    [issue, setIssue] = useState<string>(),
    [drag, setDrag] = useState<Drag>(),
    [preview, setPreview] = useState<ReturnType<typeof scene>>()
  const [measure] = useState(() => (box: HTMLDivElement | null) => {
    if (box === null) return
    const read = () => {
      const { width, height } = scrolledTo(box)
      if (width > 0 && height > 0)
        setSize((old) => (old.width === width && old.height === height ? old : { width, height }))
    }
    read()
    return watchSize(box, read)
  })
  const current = viewport({ ...position, ...size })
  if (isRefusal(current)) return <p role="alert">{current.message}</p>
  const { zoom, center } = current.camera,
    active = byId.get(selected ?? '')
  const can: Controls['can'] = (edit) =>
    tags === undefined && !presenting && atLeast(view.role, 'editor') && host.canDo?.(edit) === true
  const send: Controls['send'] = (edits, message, since) => {
    if (!edits.every(({ edit }) => can(edit))) return false
    if (since !== undefined && since !== host.view().revision) {
      setIssue('The Board changed. Check the current layout and try again.')
      return false
    }
    const failure = host.edit(edits, message, since)
    setIssue(failure?.refusal.message)
    return failure === undefined
  }
  const styling = { frames, blocked, actor: view.me?.id, revision: view.revision, can, send }
  const select = (item: WorldFrame, recenter: boolean) => {
    setSelected(item.id)
    setIssue(undefined)
    host.here(item.id)
    if (recenter) setPosition({ center: middle(item), zoom })
  }
  const navigate = (next: Viewport | Refusal) => {
    if (isRefusal(next)) {
      setIssue(next.message)
      return
    }
    setPosition({ center: next.camera.center, zoom: next.camera.zoom })
  }
  const pan = (x: number, y: number) => navigate(current.pan({ space: 'pixel', x, y }))
  const scale = (factor: number, anchor: Position = { x: size.width / 2, y: size.height / 2 }) =>
    navigate(current.zoomAt({ ...anchor, space: 'pixel' }, Math.max(1 / 64, Math.min(64, zoom * factor))))
  const add = (): void => {
    if (send([newFrame(center, frames.length)], 'Add frame')) {
      const created = Array.from(host.view().reader.frames.values()).at(-1)
      if (created !== undefined) select(created, false)
    }
  }
  const begin = (event: PointerEvent, frame?: WorldFrame) => {
    if (!event.isPrimary || event.button !== 0) return
    event.stopPropagation()
    if (frame !== undefined) {
      select(frame, false)
      if (!can('moveFrame') || frame.locked || blocked.has(frame.id)) return
    }
    setDrag({
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      start: current,
      revision: view.revision,
      frame,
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
      const target = { id: item.id, x: item.x + x / drag.start.camera.zoom, y: item.y + y / drag.start.camera.zoom }
      if (!done) setPreview(scene(host.view().reader, target))
      else if (x !== 0 || y !== 0) send([{ edit: 'moveFrame', ...target }], 'Move frame', drag.revision)
    }
  }
  const omitted = new Set<string>()
  if (presenting)
    for (const frame of frames) {
      if (frame.hidden || (frame.parent !== null && omitted.has(frame.parent))) omitted.add(frame.id)
    }
  const moving = drag?.revision === view.revision ? preview : undefined
  const displayed = moving === undefined ? byId : new Map(moving.map((frame) => [frame.id, frame]))
  const visible =
    moving === undefined
      ? index.visible(current)
      : paintBoxes(moving).filter(
          ({ x, y, width, height }) =>
            x <= current.region.right &&
            x + width >= current.region.left &&
            y <= current.region.bottom &&
            y + height >= current.region.top,
        )
  return (
    <div className="ao-board">
      <div className="ao-board-tools" role="group" aria-label="Board controls">
        <select
          aria-label="Choose a frame"
          className="ao-input"
          value={active?.id ?? ''}
          onChange={(event) => {
            const frame = byId.get(event.currentTarget.value)
            if (frame !== undefined) select(frame, true)
          }}
        >
          {active === undefined ? <option value="">Choose a frame</option> : null}
          {frames
            .filter((frame) => !omitted.has(frame.id))
            .map((frame) => (
              <option key={frame.id} value={frame.id}>
                {frame.label === '' ? frame.id : frame.label}
              </option>
            ))}
        </select>
        {presenting
          ? null
          : download?.(
              frames.filter((frame) => frame.parent === null && !frame.hidden),
              active?.id,
              view.revision,
            )}
        {presenting ? null : template?.(tags)}
        {!presenting && can('addFrame') ? props.sessions?.(center, view.revision, active?.id) : null}
        <AddMedia
          host={host}
          revision={view.revision}
          center={center}
          issue={setIssue}
          brush={brush}
          ink={ink}
          can={can}
          send={send}
        />
        <DiagramControls {...styling} center={center} />
        {can('addFrame') ? <Press icon="plus" says="Add frame" look="main" onPress={add} /> : null}
        {presenting || frames.some((frame) => frame.hidden) ? (
          <Press
            says={presenting ? 'Exit preview' : 'Presentation preview'}
            onPress={() => setPresenting(!presenting)}
          />
        ) : null}
        {!presenting && atLeast(view.role, 'editor') ? (
          <>
            <IconPress
              icon="undo"
              says="Undo"
              off={!view.canUndo}
              onPress={() => {
                void host.undo()
              }}
            />
            <IconPress
              icon="redo"
              says="Redo"
              off={!view.canRedo}
              onPress={() => {
                void host.redo()
              }}
            />
          </>
        ) : null}
        <span className="ao-spread" />
        <IconPress says="Pan left" icon="left" onPress={() => pan(size.width / 3, 0)} />
        <IconPress says="Pan up" icon="up" onPress={() => pan(0, size.height / 3)} />
        <IconPress says="Pan down" icon="down" onPress={() => pan(0, -size.height / 3)} />
        <IconPress says="Pan right" icon="right" onPress={() => pan(-size.width / 3, 0)} />
        <IconPress says="Zoom out" icon="minus" onPress={() => scale(0.8)} />
        <Press
          says={String(Math.round(zoom * 100)) + '%'}
          onPress={() => setPosition({ center: middle(active), zoom: 1 })}
        />
        <IconPress says="Zoom in" icon="plus" onPress={() => scale(1.25)} />
      </div>
      {active !== undefined &&
      !active.locked &&
      !blocked.has(active.id) &&
      (can('styleFrame') || can('arrangeFrames') || can('addBranch') || can('moveBranch')) ? (
        <LayoutControls key={active.id} frame={active} {...styling} />
      ) : null}
      {active !== undefined &&
      !presenting &&
      !active.locked &&
      !blocked.has(active.id) &&
      (can('stackFrame') || can('hideFrame')) ? (
        <LayerControls key={active.id} frame={active} frames={frames} can={can} send={send} revision={view.revision} />
      ) : null}
      {issue === undefined ? null : (
        <p className="ao-wrong" role="alert">
          {issue}
        </p>
      )}
      <div
        ref={measure}
        role="region"
        aria-label="Board canvas"
        className="ao-board-canvas"
        onWheel={(event) => {
          if (!drag) scale(event.deltaY < 0 ? 1.125 : 1 / 1.125, pointIn(event.currentTarget, event))
        }}
        onPointerDownCapture={(event) => {
          if (event.isPrimary && event.button === 0) event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerDown={(event) => begin(event)}
        onPointerMove={(event) => move(event, false)}
        onPointerUp={(event) => move(event, true)}
        onPointerCancel={(event) => {
          if (event.pointerId === drag?.pointer) cancel()
        }}
        onLostPointerCapture={(event) => {
          if (event.pointerId === drag?.pointer) cancel()
        }}
      >
        {frames.length === 0 ? (
          <p className="ao-board-empty">
            {can('addFrame') ? 'Add a frame to start your board.' : 'This board has no frames.'}
          </p>
        ) : null}
        {visible.map(({ id, x, y, width, height }) => {
          if (omitted.has(id)) return null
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
              select={select}
            />
          )
        })}
        <MindMaps frames={moving ?? frames} omitted={omitted} viewport={current} />
        <ConnectorLayer frames={moving ?? frames} edges={edges} omitted={omitted} viewport={current} />
        {brush !== undefined && can('drawStroke') ? (
          <InkPad
            brush={brush}
            revision={view.revision}
            viewport={current}
            send={send}
            finish={(message) => {
              ink(undefined)
              if (message !== undefined) setIssue(message)
            }}
          />
        ) : null}
      </div>
      <ConnectorControls
        initial={edge?.id}
        frames={frames}
        edges={edges}
        blocked={blocked}
        can={can}
        send={send}
        revision={view.revision}
      />
      {active !== undefined && !active.locked && !blocked.has(active.id) && active.artwork !== undefined ? (
        <SelectedMedia
          key={active.id + '/' + view.revision}
          item={active}
          revision={view.revision}
          send={send}
          can={can}
        />
      ) : null}
      {active !== undefined && !active.locked && !blocked.has(active.id) && can('resizeLane') ? (
        <LaneControls key={active.id} frame={active} frames={frames} revision={view.revision} send={send} />
      ) : null}
      {active === undefined || presenting ? null : (
        <FrameProperties
          key={JSON.stringify([active.id, active.label, active.x, active.y, active.locked, blocked.has(active.id)])}
          frame={active}
          frames={frames}
          blocked={blocked}
          actor={view.me?.id}
          can={can}
          send={send}
        />
      )}
    </div>
  )
}
