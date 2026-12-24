import { refuse } from '../kernel/define/refusal.ts'
import { type BoardReader, commentPoint, scene } from '../model/frame.ts'

export function discussions(state: BoardReader | undefined) {
  if (state === undefined) return refuse('deleted', 'Open a board to inspect discussions')
  const items = new Map(scene(state).map((item) => [item.id, item]))
  const result = []
  for (const comment of state.margin.comments) {
    const point = commentPoint(comment.at)
    const frame = point === undefined ? undefined : items.get(point.id)
    if (point === undefined || frame === undefined) return refuse('deleted', 'Choose an existing discussion anchor')
    result.push({ comment, x: frame.x + frame.width * point.x, y: frame.y + frame.height * point.y })
  }
  return result
}
