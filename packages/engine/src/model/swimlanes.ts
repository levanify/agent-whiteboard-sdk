import { mustBe } from '../kernel/define/read-as.ts'
import { type BoardReader, extent, type Frame, frame } from './frame.ts'

/** Lanes across lie below one another with their names at the left. Lanes down stand side by side with names on top. */
export type LaneWay = NonNullable<Frame['lane']>
export const laneSizes = {
  head: { across: 120, down: 40 },
  /** Of a new lane. */
  across: { width: 960, height: 160 },
  down: { width: 260, height: 560 },
}
interface Sized {
  readonly width: number
  readonly height: number
  readonly lane?: LaneWay | undefined
}
/** The part of a lane that has its name in it. */
export const laneHead = ({ width, height, lane }: Sized) => ({
  width: lane === 'across' ? Math.min(laneSizes.head.across, width / 2) : width,
  height: lane === 'down' ? Math.min(laneSizes.head.down, height / 2) : height,
})
/** The least size at which a lane still holds all that is in it. */
export function leastIn(state: Pick<BoardReader, 'frames' | 'children'>, { id, lane }: Frame) {
  const { head } = laneSizes,
    inside = [...(state.children.get(id) ?? [])].flatMap((one) => state.frames.get(one) ?? [])
  return {
    width: Math.max(lane === 'across' ? head.across * 2 : 80, ...inside.map((one) => one.x + one.width)),
    height: Math.max(lane === 'down' ? head.down * 2 : 60, ...inside.map((one) => one.y + one.height)),
  }
}

/** Puts lanes edge to edge in this order, all as long as the longest, with their frame around them. */
export function lanesLaid(way: LaneWay, pool: Frame | undefined, lanes: readonly Frame[]): readonly Frame[] {
  if (pool === undefined) return lanes
  const isAcross = way === 'across',
    side = isAcross ? 'height' : 'width',
    long = isAcross ? 'width' : 'height',
    length = Math.max(...lanes.map((lane) => lane[long]))
  let at = 0
  const placed = lanes.map((lane) => {
    const place = isAcross ? { x: 0, y: at } : { x: at, y: 0 }
    at += lane[side]
    return mustBe(frame, { ...lane, parent: pool.id, lane: way, ...place, [long]: length })
  })
  return [mustBe(frame, { ...pool, [long]: mustBe(extent, length), [side]: mustBe(extent, at) }), ...placed]
}
export const laneLook = {
  preset: 'rect',
  fill: '#ffffff',
  colour: '#192738',
  size: 14,
  bold: true,
  italic: false,
  borderColour: '#cbd2db',
} as const
