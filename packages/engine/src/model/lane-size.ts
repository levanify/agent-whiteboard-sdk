import { Result } from 'effect'
import { readAs } from '../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../kernel/define/refusal.ts'
import { type BoardReader, called, extent, type FrameId } from './frame.ts'
import { existing, kanbanOf, laid } from './kanban.ts'
import { leastIn } from './swimlanes.ts'

const sides = ['width', 'height'] as const
interface Size {
  readonly width: number
  readonly height: number
}
/**
 * All lanes and the frame around them, after one lane or the whole gets this size. A lane does not get smaller than
 * what is in it: it says so, or with `stops` it gets the least size that will do.
 */
export function lanesSized(state: BoardReader, id: FrameId, size: Partial<Size>, stops = false) {
  const item = existing(state, id)
  if (isRefusal(item)) return item
  const { way, board, columns = [] } = kanbanOf(state, item.id) ?? {},
    target = item.lane === undefined ? columns.at(-1)?.frame : item
  if (way === undefined || board === undefined || target === undefined)
    return refuse('invalid', 'Choose a swimlane, or the frame around swimlanes')
  const isAll = item.id === board.id,
    [side, long] = way === 'across' ? (['height', 'width'] as const) : (['width', 'height'] as const),
    others = isAll ? board[side] - target[side] : 0,
    wanted = { [side]: (size[side] ?? item[side]) - others, [long]: size[long] ?? item[long] } as unknown as Size
  // A step that sticks out of a lane already is no reason to keep other lanes as they are.
  const least = columns.map(({ frame }) => {
      const room = leastIn(state, frame)
      return { frame, room, width: Math.min(room.width, frame.width), height: Math.min(room.height, frame.height) }
    }),
    length = stops ? Math.max(wanted[long], ...least.map((one) => one[long])) : wanted[long]
  const next = []
  for (const { frame, room, ...floor } of least) {
    const own = frame.id === target.id ? (stops ? Math.max(wanted[side], floor[side]) : wanted[side]) : frame[side],
      to = { [side]: own, [long]: length } as unknown as Size
    if (sides.some((one) => to[one] < floor[one]))
      return refuse(
        'invalid',
        `${called(frame)} needs at least ${Math.ceil(room.width)} x ${Math.ceil(room.height)} for what is in it. Move that first, or give it more room`,
      )
    const [width, height] = [readAs(extent, to.width), readAs(extent, to.height)]
    if (Result.isFailure(width) || Result.isFailure(height)) return refuse('invalid', 'Choose a smaller size')
    next.push({ frame: { ...frame, width: width.success, height: height.success }, cards: [] })
  }
  return { target: target.id, frames: laid({ board, way, columns: next }) }
}
