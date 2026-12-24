import type { Comment } from '../drawing/model/margin.ts'
import { isRefusal, refuse } from '../kernel/define/refusal.ts'
import { pointAlong, routeEach } from '../layout/routes.ts'
import { type CommentSpot, commentSpot } from '../model/comment-spot.ts'
import { frameOf, type Point } from '../model/connector.ts'
import { type BoardReader, scene } from '../model/frame.ts'

export interface Discussion extends Point {
  readonly comment: Comment
  readonly spot: CommentSpot
}
/** Every discussion with its place on the board. One on a line is where the line runs now. */
export function discussionsOn(state: BoardReader, placed = scene(state)): readonly Discussion[] {
  const { comments } = state.margin
  if (comments.length === 0) return []
  const frames = new Map<string, (typeof placed)[number]>(placed.map((frame) => [frame.id, frame])),
    spots = comments.flatMap((comment) => {
      const spot = commentSpot(comment.at)
      return spot === undefined ? [] : [{ comment, spot }]
    }),
    asked = new Set(spots.flatMap(({ spot }) => (spot.on === 'line' ? [spot.id] : []))),
    ways = new Map(
      asked.size === 0 ? [] : routeEach(state.edges.values(), placed).map(({ edge, path }) => [edge.id, path]),
    )
  const pointOf = (spot: CommentSpot): Point | undefined => {
    if (spot.on === 'board') return { x: spot.x, y: spot.y }
    if (spot.on === 'frame') {
      const frame = frames.get(spot.id)
      return frame && { x: frame.x + frame.width * spot.x, y: frame.y + frame.height * spot.y }
    }
    const path = ways.get(spot.id)
    if (path === undefined) return undefined
    if (!isRefusal(path)) return pointAlong(path.points, spot.along)
    // A line that cannot be drawn still has what is said about it, at the frame it starts from.
    const start = state.edges.get(spot.id)?.from,
      from = frames.get((start && frameOf(start)) ?? '')
    return from && { x: from.x + from.width / 2, y: from.y + from.height / 2 }
  }
  return spots.flatMap(({ comment, spot }) => {
    const point = pointOf(spot)
    return point === undefined ? [] : [{ comment, spot, x: point.x, y: point.y }]
  })
}

export function discussions(state: BoardReader | undefined) {
  if (state === undefined) return refuse('deleted', 'Open a board to inspect discussions')
  const found = discussionsOn(state)
  return found.length === state.margin.comments.length
    ? found
    : refuse('deleted', 'Choose an existing discussion anchor')
}
