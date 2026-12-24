import { isRefusal } from '../kernel/define/refusal.ts'
import { type Connector, type End, frameOf } from '../model/connector.ts'
import { boxOf, goesThrough } from './free-place.ts'
import type { Placed, PlacedBoard } from './placed-board.ts'
import { Router, routeEach } from './routes.ts'

const inset = 3
const sides = ['right', 'bottom', 'left', 'top'] as const
const placesOf = (end: End): readonly End[] => ('id' in end ? sides.map((side) => ({ id: end.id, side })) : [end])

/** Lanes stand side by side and are as long as each other. A connector may cross one that is empty. */
function isLane(view: PlacedBoard, frame: Placed): boolean {
  const { left, right, top, bottom } = frame.paint
  const near = { left: left - 1, right: right + 1, top: top - 1, bottom: bottom + 1 }
  return view
    .at(near)
    .some(
      (other) =>
        other !== frame &&
        other.parent === frame.parent &&
        ((other.x === frame.x && other.width === frame.width) ||
          (other.y === frame.y && other.height === frame.height)) &&
        view.carries(other),
    )
}

interface Way {
  readonly long: number
  readonly turns: number
  /** The frames it runs through although it does not belong to them. */
  readonly over: readonly Placed[]
}
/** Where each connector would run, and over what. */
export function connectorWays(board: PlacedBoard) {
  const router = new Router(),
    grounds = new Map<Placed, boolean>()
  const isGround = (frame: Placed) => {
    const known =
      grounds.get(frame) ??
      (frame.style?.preset === 'section' || frame.lane !== undefined || board.carries(frame) || isLane(board, frame))
    grounds.set(frame, known)
    return known
  }
  const drawn = new Map(routeEach(board.state.edges.values(), board.frames).map(({ edge, path }) => [edge, path]))
  /** A connector of the board among all the others, and one that is tried on sides of its own. */
  const routeOf = (edge: Connector) => drawn.get(edge) ?? router.route([edge], board.frames)[0]?.path
  const wayOf = (edge: Connector): Way | undefined => {
    const path = routeOf(edge)
    if (path === undefined || isRefusal(path)) return undefined
    const { points } = path,
      over = new Set<Placed>()
    let long = 0
    for (const [i, to] of points.entries()) {
      const from = points[i - 1]
      if (from === undefined) continue
      long += Math.abs(to.x - from.x) + Math.abs(to.y - from.y)
      const box = {
        left: Math.min(from.x, to.x),
        right: Math.max(from.x, to.x),
        top: Math.min(from.y, to.y),
        bottom: Math.max(from.y, to.y),
      }
      for (const frame of board.at(box)) {
        const isOwn =
          (frame.id === frameOf(edge.from) && i === 1) || (frame.id === frameOf(edge.to) && i === points.length - 1)
        if (isOwn || over.has(frame) || board.isInk(frame) || !goesThrough(from, to, boxOf(frame), inset)) continue
        if (!isGround(frame)) over.add(frame)
      }
    }
    return { long, turns: points.length - 2, over: [...over] }
  }
  /** The same connector on the sides that give the shortest way over nothing, if there are any. Some cost more. */
  const clearest = (edge: Connector, extra: (edge: Connector) => number = () => 0): Connector | undefined => {
    let best: Connector | undefined,
      long = Infinity
    for (const from of placesOf(edge.from))
      for (const to of placesOf(edge.to)) {
        const other = { ...edge, from, to },
          way = wayOf(other)
        if (way?.over.length !== 0) continue
        const cost = way.long + extra(other)
        if (cost >= long) continue
        best = other
        long = cost
      }
    return best
  }
  return { routeOf, wayOf, clearest, isGround }
}
