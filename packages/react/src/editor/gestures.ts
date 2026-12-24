import {
  type BoardReader,
  type Connector,
  framesOf,
  isRefusal,
  loosened,
  type Refusal,
  relocated,
  revised,
  scene,
  type Viewport,
} from '@agent-whiteboard/engine'
import { type PointerEvent, type SyntheticEvent, type TouchEvent, useRef, useState } from 'react'
import { isApple, pointIn } from '../controls/hooks/place.ts'
import {
  axesOf,
  type Corner,
  eighth,
  keepsShape,
  moving,
  type Placed,
  resizedAsTurned,
  resizing,
  scaled,
  stretched,
  stretching,
  turnOf,
  withLanes,
} from './changes.ts'
import {
  around,
  type Box,
  boxArea,
  type Chosen,
  drawn,
  nothing,
  outermost,
  type Picked,
  type Point,
  picked,
  pressed,
  reaches,
  toggled,
  withInsides,
  within,
} from './chosen.ts'
import { dropping } from './dropping.ts'
import { slackOf, watchFingers } from './fingers.ts'
import type { Command, Controls, WorldFrame } from './frame-properties.tsx'
import { loopArea } from './lasso.tsx'
import { type Axis, type Guide, snapCorner, snapMove, snapReach } from './snapping.ts'

type Scene = ReturnType<typeof scene>
interface Held {
  readonly pointer: number
  readonly from: Point
  readonly start: Viewport
  readonly revision: number
  readonly hasMoved: boolean
  readonly slack: number
  /** What is chosen if the pointer comes up where it went down. */
  readonly tap: Chosen | undefined
}
interface Moved extends Picked {
  readonly box: Box
  readonly others: readonly Box[]
  readonly shown?: Scene
  /** The lines that go along, as they are now. */
  readonly moved?: readonly Connector[]
  readonly guides?: readonly Guide[]
  /** Where it would go into a kanban, a section or a lane. */
  readonly mark?: Box | undefined
}
type Gesture = Held &
  (
    | { readonly kind: 'pan' }
    | { readonly kind: 'marquee'; readonly base: Chosen; readonly area?: Box }
    | { readonly kind: 'lasso'; readonly base: Chosen; readonly loop: readonly Point[] }
    | (Moved & { readonly kind: 'move'; readonly isCopy: boolean })
    | (Moved & { readonly kind: 'resize'; readonly corner: Corner })
  )
interface Pinch {
  readonly start: Viewport
  readonly from: readonly [Point, Point]
}
interface Input extends Pick<Controls, 'can' | 'send'> {
  readonly reader: () => BoardReader
  readonly revision: number
  readonly frames: Scene
  readonly byId: ReadonlyMap<string, WorldFrame>
  readonly edges: readonly Connector[]
  readonly blocked: ReadonlySet<string>
  /** What is on the screen, to line up with. */
  readonly inSight: () => readonly WorldFrame[]
  readonly chosen: Chosen
  readonly viewport: Viewport
  /** The hand is out, so every press moves the board. */
  readonly pans: boolean
  /** The lasso is out, so a press on what is not chosen begins a loop. */
  readonly lassos: boolean
  readonly presenting: boolean
  /** Each press adds to the choice, as with Shift. */
  readonly adds: boolean
  /** A pen draws without a press on the tool first. Not there if it chooses like a mouse. */
  readonly draw: ((event: globalThis.PointerEvent) => void) | undefined
  readonly grid: boolean
  readonly choose: (chosen: Chosen) => void
  readonly navigate: (next: Viewport | Refusal) => void
  readonly duplicate: (
    picked: Picked,
    by: Point,
    join: (copies: ReadonlyMap<string, string>) => readonly Command[],
  ) => void
}
const middleOf = ([a, b]: readonly [Point, Point]): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const apart = ([a, b]: readonly [Point, Point]): number => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))

/** Always the same list, so that the frames are not all drawn again when a tool is picked. */
const noFrames: readonly WorldFrame[] = []
/** The board itself, or something that lies open on it: a press there can draw, or open the menu when it is held. */
const isOpenTo = (canvas: Element, target: EventTarget): target is Element =>
  target instanceof Element &&
  (target === canvas ||
    target.closest('[data-frame], .ao-line-hit, .ao-line-label, .ao-board-grab, .ao-table-cells, .ao-task-middle') !==
      null)

/** What a mouse, a pen or fingers do on the canvas, from where they go down to where they come up. */
export function useGestures(input: Input) {
  const { frames, byId, edges, blocked, chosen, viewport, presenting, can, send, choose, navigate } = input
  const [gesture, setGesture] = useState<Gesture>(),
    [pinch, setPinch] = useState<Pinch>()
  const [fingers] = useState(watchFingers),
    last = useRef<string>(undefined)
  const free = (frame: WorldFrame | undefined) => frame !== undefined && !frame.locked && !blocked.has(frame.id)
  const changeable = ({ roots, lines }: Picked): Picked => ({
    roots: roots.filter(free),
    lines: lines.filter((edge) => framesOf(edge).every((id) => free(byId.get(id)))),
  })

  const held = (event: PointerEvent, tap?: Chosen): Held => ({
    pointer: event.pointerId,
    from: { x: event.clientX, y: event.clientY },
    start: viewport,
    revision: input.revision,
    hasMoved: false,
    slack: slackOf(event.pointerType),
    tap,
  })
  // Ctrl and a click is a right click on a Mac.
  const adds = (event: PointerEvent) => event.shiftKey || input.adds
  const isMain = (event: PointerEvent) =>
    event.isPrimary && event.button === 0 && !(event.ctrlKey && isApple() && event.pointerType === 'mouse')
  const movable = ({ roots, lines }: Picked): Moved | undefined => {
    const box = around([...roots, ...reaches(lines, frames, edges)]),
      inside = withInsides(roots, frames)
    return box === undefined
      ? undefined
      : { roots, lines, box, others: input.inSight().filter((frame) => !inside.has(frame.id)) }
  }

  const lasso = (event: PointerEvent, tap?: Chosen) => {
    if (!adds(event)) choose(nothing)
    setGesture({ kind: 'lasso', base: adds(event) ? chosen : nothing, loop: [], ...held(event, tap) })
  }
  const pressCanvas = (event: PointerEvent) => {
    if (!isMain(event)) return
    last.current = undefined
    if (presenting) setGesture({ kind: 'pan', ...held(event) })
    else if (input.lassos) lasso(event)
    else if (event.pointerType === 'touch') setGesture({ kind: 'pan', ...held(event, nothing) })
    else {
      if (!adds(event)) choose(nothing)
      setGesture({ kind: 'marquee', base: adds(event) ? chosen : nothing, ...held(event) })
    }
  }
  const pressFrame = (event: PointerEvent, frame: WorldFrame) => {
    if (!isMain(event)) return
    event.stopPropagation()
    last.current = frame.id
    if (presenting) {
      setGesture({ kind: 'pan', ...held(event) })
      return
    }
    const ids = pressed(frame, chosen, frames),
      // Among several, what is inside one of them is a part of it to hold them by.
      isChosen = (chosen.size > 1 ? withInsides(outermost(chosen, frames), frames) : chosen).has(frame.id),
      alone: Chosen = adds(event) ? toggled(chosen, ids) : new Set(ids)
    if (input.lassos && !isChosen) {
      lasso(event, alone)
      return
    }
    // A finger moves a frame once it is chosen. Before that it moves the board, or a full board could not be moved.
    if (event.pointerType === 'touch' && !isChosen) {
      setGesture({ kind: 'pan', ...held(event, alone) })
      return
    }
    const next = isChosen ? chosen : alone,
      tap = isChosen ? alone : undefined
    if (!isChosen) choose(next)
    const { roots, lines } = picked(next, frames, edges),
      moved = can('moveFrame') && free(frame) ? movable(changeable({ roots, lines })) : undefined
    if (moved === undefined) setGesture({ kind: 'marquee', base: adds(event) ? next : nothing, ...held(event, tap) })
    else setGesture({ kind: 'move', isCopy: false, ...moved, ...held(event, tap) })
  }
  /** Says whether the line can be pulled by itself. Otherwise the press is for the whole choice. */
  const pressConnector = (event: PointerEvent, edge: Connector): boolean => {
    const { id } = edge,
      alone: Chosen = adds(event) ? toggled(chosen, [id]) : new Set([id])
    last.current = id
    if (!isMain(event)) {
      if (event.button === 2 && !chosen.has(id)) choose(alone)
      return false
    }
    if (input.lassos && !chosen.has(id)) {
      event.stopPropagation()
      lasso(event, alone)
      return false
    }
    if (event.pointerType === 'touch' && !chosen.has(id)) {
      event.stopPropagation()
      setGesture({ kind: 'pan', ...held(event, alone) })
      return false
    }
    if (chosen.has(id) && chosen.size > 1) {
      event.stopPropagation()
      const moved = can('moveFrame') ? movable(changeable(picked(chosen, frames, edges))) : undefined
      if (moved !== undefined) setGesture({ kind: 'move', isCopy: false, ...moved, ...held(event, alone) })
      return false
    }
    if (adds(event)) event.stopPropagation()
    choose(alone)
    return !adds(event)
  }
  const pressCorner = (event: PointerEvent, corner: Corner, chosenNow: Picked) => {
    if (!isMain(event)) return
    event.stopPropagation()
    const moved = movable(chosenNow)
    if (moved !== undefined) setGesture({ kind: 'resize', corner, ...moved, ...held(event) })
  }

  const moveTo = (now: Extract<Gesture, { kind: 'move' }>, event: PointerEvent, isDone: boolean) => {
    const { zoom } = now.start.camera
    let x = Math.round((event.clientX - now.from.x) / zoom),
      y = Math.round((event.clientY - now.from.y) / zoom),
      axes: readonly Axis[] = ['x', 'y']
    if (event.shiftKey) {
      axes = Math.abs(x) >= Math.abs(y) ? ['x'] : ['y']
      if (axes[0] === 'x') y = 0
      else x = 0
    }
    const isCopy = event.altKey && can('insertFrames'),
      isSnapping = !event.ctrlKey && !event.metaKey
    const snapped = isSnapping
      ? snapMove({ ...now.box, x: now.box.x + x, y: now.box.y + y }, axes, {
          others: isCopy ? input.inSight() : now.others,
          reach: snapReach / zoom,
          grid: input.grid,
        })
      : undefined
    const by = { x: x + (snapped?.x ?? 0), y: y + (snapped?.y ?? 0) }
    const targets = now.roots.map(({ id, x, y }) => ({ id, x: eighth(x + by.x), y: eighth(y + by.y) }))
    const drop = (copies?: ReadonlyMap<string, string>) => dropping(frames, blocked, targets, copies)
    if (isDone) {
      if (by.x === 0 && by.y === 0) return
      if (isCopy) {
        input.duplicate(now, by, (copies) => drop(copies).edits)
        return
      }
      const { edits, says } = drop(),
        all = [...edits, ...moving({ roots: [], lines: now.lines }, by)]
      if (all.length > 0) send(all, now.roots.length === 0 ? 'Move connectors' : says, now.revision)
      return
    }
    const { mark, stays } = drop(isCopy ? new Map() : undefined),
      going = now.roots.filter((frame) => !stays.includes(frame.id))
    const placed = new Map<string, Placed>(
      going.map(({ id, x, y, width, height }) => [id, { x: x + by.x, y: y + by.y, width, height }]),
    )
    const inside = withInsides(now.roots, frames)
    const moved = !isCopy
      ? now.lines.map((edge) => relocated(edge, (id) => id, by) ?? edge)
      : drawn(now.lines, frames, edges)
          // The copy of a line comes loose from a frame that is not copied with it.
          .filter(({ edge }) => !framesOf(edge).some((id) => inside.has(id)))
          .flatMap(({ edge, path }) => {
            const loose = loosened(edge, path)
            return (loose && relocated(loose, (id) => id, by)) ?? []
          })
    setGesture({
      ...now,
      hasMoved: true,
      isCopy,
      moved,
      mark,
      shown: scene(input.reader(), placed),
      guides: snapped?.guides ?? [],
    })
  }
  const resizeTo = (now: Extract<Gesture, { kind: 'resize' }>, event: PointerEvent, isDone: boolean) => {
    const { zoom } = now.start.camera,
      { box, corner, roots, lines } = now,
      keeps = event.shiftKey || keepsShape(roots),
      degrees = turnOf(now)
    let by = { x: (event.clientX - now.from.x) / zoom, y: (event.clientY - now.from.y) / zoom },
      guides: readonly Guide[] = []
    if (!keeps && degrees === 0 && !event.ctrlKey && !event.metaKey) {
      const at = {
        x: box.x + (corner.endsWith('e') ? box.width : 0) + by.x,
        y: box.y + (corner.startsWith('s') ? box.height : 0) + by.y,
      }
      const snapped = snapCorner(at, { others: now.others, reach: snapReach / zoom, grid: input.grid }, axesOf(corner))
      by = { x: by.x + snapped.x, y: by.y + snapped.y }
      guides = snapped.guides
    }
    const to = resizedAsTurned(box, corner, by, { keepsShape: keeps, fromMiddle: event.altKey, degrees }),
      placed = withLanes(input.reader(), roots, scaled(roots, box, to, frames)),
      pulled = drawn(lines, frames, edges).map(({ edge, path }) => ({ edge, change: stretched(edge, path, box, to) }))
    if (isDone) {
      const edits = [
        ...resizing(roots, placed, frames),
        ...pulled.flatMap(({ edge, change }) => stretching(edge.id, change)),
      ]
      if (edits.length > 0) send(edits, roots.length === 1 ? 'Resize frame' : 'Resize frames', now.revision)
      return
    }
    const shown = scene(input.reader(), placed),
      boxes = new Map<string, WorldFrame>(shown.map((frame) => [frame.id, frame]))
    const moved = pulled.map(({ edge, change }) => {
      const next = revised(edge, change, (id) => boxes.get(id))
      return isRefusal(next) ? edge : next
    })
    setGesture({ ...now, hasMoved: true, shown, moved, guides })
  }
  const move = (event: PointerEvent, isDone: boolean): void => {
    if (gesture === undefined || event.pointerId !== gesture.pointer) return
    const by = { x: event.clientX - gesture.from.x, y: event.clientY - gesture.from.y }
    if (isDone) setGesture(undefined)
    if (!gesture.hasMoved && Math.hypot(by.x, by.y) < gesture.slack) {
      if (isDone && gesture.tap !== undefined) choose(gesture.tap)
      return
    }
    if (gesture.kind === 'pan') {
      navigate(gesture.start.pan({ space: 'pixel', ...by }))
      if (!gesture.hasMoved && !isDone) setGesture({ ...gesture, hasMoved: true })
    } else if (gesture.kind === 'marquee') {
      const box = event.currentTarget,
        began = pointIn(box, { clientX: gesture.from.x, clientY: gesture.from.y }),
        from = gesture.start.unproject({ space: 'pixel', ...began }),
        to = gesture.start.unproject({ space: 'pixel', ...pointIn(box, event) })
      if (isRefusal(from) || isRefusal(to)) return
      const area = {
        x: Math.min(from.x, to.x),
        y: Math.min(from.y, to.y),
        width: Math.abs(from.x - to.x),
        height: Math.abs(from.y - to.y),
      }
      choose(new Set([...gesture.base, ...within(boxArea(area), frames, edges, blocked)]))
      if (!isDone) setGesture({ ...gesture, hasMoved: true, area })
    } else if (gesture.kind === 'lasso') {
      const at = gesture.start.unproject({ space: 'pixel', ...pointIn(event.currentTarget, event) }),
        last = gesture.loop.at(-1)
      if (isRefusal(at)) return
      // A slow hand would give more points than anybody can see.
      if (!isDone && last !== undefined && Math.hypot(at.x - last.x, at.y - last.y) * viewport.camera.zoom < 3) return
      const loop = [...gesture.loop, { x: at.x, y: at.y }]
      choose(new Set([...gesture.base, ...within(loopArea(loop), frames, edges, blocked)]))
      if (!isDone) setGesture({ ...gesture, hasMoved: true, loop })
    } else if (gesture.kind === 'move') moveTo(gesture, event, isDone)
    else resizeTo(gesture, event, isDone)
  }
  const cancel = () => setGesture(undefined)

  const twoFingers = (box: Element): readonly [Point, Point] | undefined => {
    const [a, b] = fingers.points()
    if (a === undefined || b === undefined) return undefined
    const at = ({ x, y }: Point) => pointIn(box, { clientX: x, clientY: y })
    return [at(a), at(b)]
  }
  const lift = (event: PointerEvent<HTMLElement>, isCancelled: boolean) => {
    fingers.up(event, isCancelled)
    if (pinch === undefined) return
    event.stopPropagation()
    const from = twoFingers(event.currentTarget),
      [left] = fingers.points(),
      [pointer] = fingers.ids()
    setPinch(from && { start: viewport, from })
    // The finger that stays goes on moving the board.
    if (from === undefined)
      setGesture(
        left && pointer !== undefined
          ? { kind: 'pan', ...held(event), pointer, from: left, hasMoved: true }
          : undefined,
      )
  }
  /** Phones have no right button, and some send no event for a press that is held. So there is one kind for all. */
  const whenHeld = (event: PointerEvent<HTMLElement>, target: Element) => {
    const { currentTarget: box, clientX, clientY, pointerId, pointerType } = event
    fingers.whenHeld(event, () => {
      cancel()
      // Whatever else the press had begun ends when it loses the pointer.
      box.setPointerCapture(pointerId)
      const says = { bubbles: true, cancelable: true, clientX, clientY, pointerId, pointerType }
      target.dispatchEvent(new window.PointerEvent('contextmenu', says))
    })
  }
  const canvas = {
    onPointerDownCapture: (event: PointerEvent<HTMLElement>) => {
      const box = event.currentTarget,
        { target, pointerType } = event
      // A button on the canvas, such as a comment, would get no click if the canvas held the pointer.
      const isOther =
        target instanceof Element && target.closest('button:not([data-frame]), a, input, textarea') !== null
      if (pointerType === 'pen') {
        fingers.penDown(event)
        setPinch(undefined)
        if (gesture !== undefined && gesture.pointer !== event.pointerId) cancel()
        if (input.draw !== undefined && event.button !== 2 && isOpenTo(box, target)) {
          event.stopPropagation()
          input.draw(event.nativeEvent)
          return
        }
      }
      if (pointerType === 'touch') {
        const count = fingers.down(event, !isOther),
          from = twoFingers(box)
        if (count === 'resting') {
          event.stopPropagation()
          return
        }
        if (from !== undefined) {
          // Two fingers move and zoom the board, whatever is under them.
          event.stopPropagation()
          for (const finger of fingers.ids()) box.setPointerCapture(finger)
          cancel()
          setPinch({ start: viewport, from })
          return
        }
      }
      if (pointerType !== 'mouse' && event.isPrimary && event.button === 0 && !presenting && isOpenTo(box, target))
        whenHeld(event, target)
      const isPan = event.button === 1 || (input.pans && event.isPrimary && event.button === 0)
      if (isPan || (event.isPrimary && event.button === 0 && !isOther)) box.setPointerCapture(event.pointerId)
      if (!isPan) return
      event.stopPropagation()
      setGesture({ kind: 'pan', ...held(event) })
    },
    onPointerMoveCapture: (event: PointerEvent<HTMLElement>) => {
      fingers.move(event)
      if (pinch === undefined) return
      event.stopPropagation()
      const now = twoFingers(event.currentTarget)
      if (now === undefined) return
      const from = middleOf(pinch.from),
        to = middleOf(now),
        zoom = (pinch.start.camera.zoom * apart(now)) / apart(pinch.from),
        zoomed = pinch.start.zoomAt({ space: 'pixel', ...from }, Math.max(1 / 64, Math.min(64, zoom)))
      navigate(isRefusal(zoomed) ? zoomed : zoomed.pan({ space: 'pixel', x: to.x - from.x, y: to.y - from.y }))
    },
    onPointerUpCapture: (event: PointerEvent<HTMLElement>) => lift(event, false),
    onPointerDown: pressCanvas,
    onPointerMove: (event: PointerEvent) => move(event, false),
    onPointerUp: (event: PointerEvent) => move(event, true),
    onPointerCancelCapture: (event: PointerEvent<HTMLElement>) => lift(event, true),
    onPointerCancel: (event: PointerEvent) => {
      if (event.pointerId === gesture?.pointer) cancel()
    },
    onLostPointerCapture: (event: PointerEvent) => {
      if (event.pointerId === gesture?.pointer) cancel()
    },
    // Not every phone makes a double-click of two taps. After the last event of the tap, all it changed is there, and
    // it may still open the keyboard.
    onTouchEnd: (event: TouchEvent) => {
      const at = fingers.takeSecondTap()
      if (at === undefined) return
      event.preventDefault()
      event.target.dispatchEvent(
        new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y }),
      )
    },
    /** The menu of the browser for a held finger. The board opens its own. */
    onContextMenuCapture: (event: SyntheticEvent) => {
      if (!event.isTrusted || !fingers.isDown()) return
      event.preventDefault()
      event.stopPropagation()
    },
  }
  const moved = gesture?.kind === 'move' || gesture?.kind === 'resize' ? gesture : undefined,
    isCopy = gesture?.kind === 'move' && gesture.isCopy,
    carried = gesture?.kind === 'move' && gesture.hasMoved ? withInsides(gesture.roots, frames) : nothing,
    onTheirWay = new Map<string, Connector>(moved?.moved?.map((edge) => [edge.id, edge]))
  return {
    canvas,
    pressFrame,
    pressConnector,
    pressCorner,
    cancel,
    /** The frame or connector that was pressed last. */
    lastPressed: () => last.current,
    isBusy: gesture !== undefined || pinch !== undefined,
    isPanning: gesture?.kind === 'pan',
    isResizing: gesture?.kind === 'resize' && gesture.hasMoved,
    /** The board as it would be if the pointer came up now. */
    shown: isCopy ? undefined : moved?.shown,
    edges: isCopy
      ? [
          ...edges,
          ...[...onTheirWay.values()].map((edge) => ({
            ...edge,
            id: `e_copyof${edge.id.slice(2)}` as Connector['id'],
          })),
        ]
      : onTheirWay.size === 0
        ? edges
        : edges.map((edge) => onTheirWay.get(edge.id) ?? edge),
    /** Copies on their way, over a board that stays as it is. */
    copies: isCopy ? (moved?.shown ?? []).filter((frame) => carried.has(frame.id)) : noFrames,
    /** What is dragged, with what it holds. It shows in front of the rest. */
    lifted: isCopy ? nothing : carried,
    area: gesture?.kind === 'marquee' ? gesture.area : undefined,
    loop: gesture?.kind === 'lasso' && gesture.hasMoved ? gesture.loop : undefined,
    guides: moved?.guides ?? [],
    mark: moved?.mark,
  }
}
