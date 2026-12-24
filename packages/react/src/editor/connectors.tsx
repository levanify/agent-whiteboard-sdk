import {
  type Connector,
  framesOf,
  isRefusal,
  type Region,
  type Route,
  Router,
  reachOf,
  type Viewport,
} from '@agent-whiteboard/engine'
import { type CSSProperties, type PointerEvent, type ReactNode, useState } from 'react'
import { pointIn } from '../controls/hooks/place.ts'
import { reasonOf } from '../language/refusals.ts'
import type { Chosen } from './chosen.ts'
import { slackOf } from './fingers.ts'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import { EndTarget, type Grounds, type Point } from './line-ends.tsx'
import { type Grip, LineHandles, type Pull, pulled } from './line-handles.tsx'
import { type LineWords, placeOfWords, wordsAt, wordsEdit } from './line-words.ts'
import { LineWriting } from './line-writing.tsx'
import { paperUnder } from './on-canvas.ts'
import { isIn, PlacedLine } from './placed-line.tsx'
import { World } from './world.tsx'

interface Layer extends Controls, Grounds {
  readonly edges: readonly Connector[]
  readonly viewport: Viewport
  readonly revision: number
  readonly chosen: Chosen
  /** Hears of every press on a line, and says whether the line itself may be pulled now. Not there for viewers. */
  readonly begin: ((event: PointerEvent, edge: Connector) => boolean) | undefined
  /** What a screen reader calls a line. */
  readonly nameOf: (edge: Connector) => string
  readonly select: (id: string) => void
  /** The label that is being written. */
  readonly writing: LineWords | undefined
  readonly write: (words: LineWords | undefined) => void
  /** For fingers, lines and their handles can be pressed from further away. */
  readonly touches?: boolean
  /** Where the frames are on the board, while some of them are dragged. */
  readonly saved?: readonly WorldFrame[]
  /** The part of the board on which lines are drawn. Without it they all are. */
  readonly near?: Region
}
interface Drawn extends Pick<Layer, 'chosen'> {
  readonly near: Region | undefined
  readonly layout: ReturnType<Router['route']>
  readonly isOpen: boolean
  readonly writing: LineWords | undefined
  readonly isOnPaper: ReturnType<typeof paperUnder>
  readonly nameOf: Layer['nameOf']
}
const lineUnder = (target: Element) => target.closest<SVGElement>('[data-line]')?.dataset['line']
/** They stand by themselves, so that moving the board passes them by. */
function Lines({ layout, near, chosen, isOpen, writing, isOnPaper, nameOf }: Drawn): ReactNode {
  return layout.flatMap(({ edge, path }) =>
    isRefusal(path) || !(near === undefined || chosen.has(edge.id) || isIn(path, near)) ? (
      []
    ) : (
      <PlacedLine
        key={edge.id}
        name={nameOf(edge)}
        path={path}
        isChosen={chosen.has(edge.id)}
        isOpen={isOpen}
        writing={edge.id === writing?.edge ? writing : undefined}
        isOnPaper={isOnPaper(reachOf(path))}
      />
    ),
  )
}
export function ConnectorLayer(props: Layer): ReactNode {
  const { edges, frames, saved, blocked, omitted, viewport, revision, chosen, begin, near, can, send, writing } = props
  const [pull, setPull] = useState<Pull>()
  // The press moves the events to the whole layer, so a double-click has to remember what was pressed.
  const [pressed, setPressed] = useState<Pick<Pull, 'edge' | 'path' | 'grip'> & { readonly at: Point | undefined }>()
  const [router] = useState(() => new Router())
  if (edges.length === 0) return null
  const { zoom } = viewport.camera,
    only = chosen.size === 1 ? [...chosen][0] : undefined,
    change = pull?.isMoving === true && pull.edge.id === only ? pulled(pull, props, zoom) : undefined,
    draft = change?.draft
  // In steps, since the browser goes through all lines again when it changes. Nobody sees the difference.
  const pixel = 2 ** (Math.round(-2 * Math.log2(zoom)) / 2)
  const layout = router.route(
    edges
      .filter((edge) => !framesOf(edge).some((id) => omitted.has(id)))
      .map((edge) => (edge.id === draft?.id ? draft : edge)),
    omitted.size > 0 ? frames.filter((frame) => !omitted.has(frame.id)) : frames,
  )
  const problem = layout.find((item) => isRefusal(item.path))?.path
  const fixed = new Set<string>(frames.flatMap((frame) => (frame.locked || blocked.has(frame.id) ? [frame.id] : [])))
  const isOpen = (edge: Connector) =>
    begin !== undefined && can('reconnectFrames') && !framesOf(edge).some((id) => fixed.has(id))
  const worldAt = (event: PointerEvent, layer: Element) => {
    const world = viewport.unproject({ ...pointIn(layer, event), space: 'pixel' })
    return isRefusal(world) ? undefined : { x: world.x, y: world.y }
  }
  const press = (edge: Connector, path: Route, grip: Grip) => (event: PointerEvent<Element>) => {
    const mayPull = begin?.(event, edge) === true
    const layer = event.currentTarget.closest('.ao-lines'),
      at = layer === null ? undefined : worldAt(event, layer)
    setPressed({ edge, path, grip, at })
    if (!mayPull) return
    event.stopPropagation()
    if (layer === null || at === undefined || !isOpen(edge)) return
    // What was pressed can go away while it is pulled, and the events would end with it.
    layer.setPointerCapture(event.pointerId)
    const still = { isLoose: false, isMoving: false }
    setPull({ pointer: event.pointerId, grip, edge, path, start: at, now: at, revision, ...still })
  }
  const pressLine = (event: PointerEvent<HTMLElement>) => {
    const target = event.target instanceof SVGElement ? event.target : undefined,
      grip = target?.dataset['grip'],
      id = target && lineUnder(target),
      line = grip === undefined ? undefined : layout.find(({ edge }) => edge.id === id)
    if (line === undefined || isRefusal(line.path)) return
    press(
      line.edge,
      line.path,
      grip === 'label' ? { kind: 'label', which: target?.dataset['which'] } : { kind: 'line' },
    )(event)
  }
  const move = (event: PointerEvent<HTMLElement>) => {
    if (pull?.pointer !== event.pointerId) return
    event.stopPropagation()
    const now = worldAt(event, event.currentTarget)
    if (now === undefined) return
    const isMoving =
      pull.isMoving || Math.hypot(now.x - pull.start.x, now.y - pull.start.y) * zoom > slackOf(event.pointerType)
    setPull({ ...pull, now, isMoving, isLoose: event.ctrlKey || event.metaKey })
  }
  const finish = (event: PointerEvent) => {
    if (pull?.pointer !== event.pointerId) return
    event.stopPropagation()
    setPull(undefined)
    if (change !== undefined) send([change.edit], change.says, pull.revision)
  }
  const pressTwice = () => {
    if (pressed === undefined || !isOpen(pressed.edge)) return
    const { edge, path, grip, at } = pressed
    if (grip.kind === 'bend')
      send([{ edit: 'bendConnector', id: edge.id, bends: path.bends.toSpliced(grip.index, 1) }], 'Remove a bend')
    else if (grip.kind === 'label') props.write({ edge: edge.id, which: grip.which })
    else if (grip.kind !== 'from' && grip.kind !== 'to' && at !== undefined)
      props.write(placeOfWords(edge, path, at, zoom))
  }
  const written = layout.find(({ edge }) => edge.id === writing?.edge),
    { edge: held, path: way } = layout.find(({ edge }) => edge.id === only) ?? {}
  return (
    <>
      <div
        className="ao-lines"
        onPointerDown={pressLine}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={() => setPull(undefined)}
        onLostPointerCapture={() => setPull(undefined)}
        onClickCapture={({ detail, target }) => {
          // A press with the mouse chooses it already. This one is from a screen reader.
          const id = detail === 0 && target instanceof SVGElement ? lineUnder(target) : undefined
          if (id !== undefined && begin !== undefined) props.select(id)
        }}
        onDoubleClick={(event) => {
          event.stopPropagation()
          pressTwice()
        }}
      >
        <World viewport={viewport}>
          <svg style={{ '--ao-pixel': pixel, '--ao-reach': props.touches === true ? 32 : 18 } as CSSProperties}>
            <Lines
              layout={layout}
              near={near}
              chosen={chosen}
              isOpen={begin !== undefined}
              writing={writing}
              nameOf={props.nameOf}
              isOnPaper={paperUnder(frames, saved)}
            />
          </svg>
        </World>
        <svg width="100%" height="100%">
          {change?.aim === undefined ? null : <EndTarget {...change.aim} viewport={viewport} />}
          {held === undefined || way === undefined || isRefusal(way) || !isOpen(held) ? null : (
            <LineHandles
              key={held.id}
              path={way}
              viewport={viewport}
              reach={props.touches === true ? 22 : 12}
              press={(grip) => press(held, way, grip)}
            />
          )}
        </svg>
      </div>
      {writing === undefined || written === undefined || isRefusal(written.path) ? null : (
        <LineWriting
          key={`${writing.edge}/${writing.which}`}
          label={wordsAt(written.path, writing)}
          look={written.path.look}
          viewport={viewport}
          revision={revision}
          done={(label, since) => {
            props.write(undefined)
            const edit = label === undefined ? undefined : wordsEdit(written.edge, writing, label)
            if (edit !== undefined) send([edit], 'Write on a line', since)
          }}
        />
      )}
      {isRefusal(problem) ? (
        <p role="status" className="ao-wrong">
          {reasonOf(problem)}
        </p>
      ) : null}
    </>
  )
}
