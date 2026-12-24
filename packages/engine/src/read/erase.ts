import { cosine, sine } from '../drawing/layout/turning.ts'
import { type BoardReader, type FrameId, scene } from '../model/frame.ts'
import { fromLine, type Point } from '../model/line.ts'

const turn = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
function between(a: Point, b: Point, c: Point, d: Point): number {
  if (turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0) return 0
  return Math.min(fromLine(a, c, d), fromLine(b, c, d), fromLine(c, a, b), fromLine(d, a, b))
}

/**
 * Finds the strokes that an eraser passes over between two points of the board. Locked strokes are left alone,
 * and so are those that hold frames or comments, as erasing them would take more than the stroke.
 */
export function eraser(state: BoardReader) {
  const locked = new Set<FrameId>(),
    talkedAbout = new Set<string>(state.margin.comments.map((comment) => comment.at.split('/')[0] ?? ''))
  const strokes = scene(state).flatMap((item) => {
    if (item.locked || (item.parent !== null && locked.has(item.parent))) locked.add(item.id)
    const { artwork, paint } = item
    return artwork?.kind !== 'ink' ||
      paint === null ||
      locked.has(item.id) ||
      state.children.has(item.id) ||
      talkedAbout.has(item.id)
      ? []
      : [{ item, paint, ink: artwork }]
  })
  return (from: Point, to: Point, radius: number): readonly FrameId[] =>
    strokes
      .filter(({ item, paint, ink }) => {
        if (
          Math.max(from.x, to.x) < paint.left - radius ||
          Math.min(from.x, to.x) > paint.right + radius ||
          Math.max(from.y, to.y) < paint.top - radius ||
          Math.min(from.y, to.y) > paint.bottom + radius
        )
          return false
        const { degrees: turned = 0, flipX, flipY } = item.style ?? {},
          degrees = -turned,
          half = { x: item.width / 2, y: item.height / 2 }
        const inside = (p: Point): Point => {
          const x = p.x - item.x - half.x,
            y = p.y - item.y - half.y
          return {
            x: (x * cosine(degrees) - y * sine(degrees)) * (flipX ? -1 : 1) + half.x,
            y: (x * sine(degrees) + y * cosine(degrees)) * (flipY ? -1 : 1) + half.y,
          }
        }
        const start = inside(from),
          end = inside(to)
        return ink.samples.some((at, i) => {
          const next = ink.samples[i + 1]
          return next !== undefined && between(start, end, at, next) <= radius + ink.width / 2
        })
      })
      .map(({ item }) => item.id)
}
