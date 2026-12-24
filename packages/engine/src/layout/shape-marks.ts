import type { PathShade } from '../drawing/layout/shape-path.ts'
import type { Frame } from '../model/frame.ts'
import { contentName } from '../model/restyle.ts'
import { type ShapeKind, shapeIn, shapeKinds } from '../model/shape.ts'
import { type Border, borderOf } from '../model/style.ts'
import { laneHead } from '../model/swimlanes.ts'
import { isDark } from './ink.ts'
import { plain } from './label.ts'
import type { Mark } from './mark.ts'

type Shaped = Pick<Frame, 'width' | 'height' | 'style' | 'entity' | 'lane'> & Parameters<typeof contentName>[0]

const shades: Readonly<Record<Exclude<PathShade, 'none'> | 'darkenFaintly', readonly [to: number, share: number]>> = {
  norm: [0, 0],
  lighten: [255, 0.4],
  lightenLess: [255, 0.2],
  darken: [0, 0.4],
  darkenLess: [0, 0.2],
  darkenFaintly: [0, 0.06],
}
/** The fill of one part of a shape. The side of a cube is a little darker than its front. */
export function shaded(fill: string, shade: PathShade | keyof typeof shades): string {
  if (fill === 'none' || shade === 'none') return 'none'
  const [to, share] = shades[shade]
  if (share === 0) return fill
  const mixed = [1, 3, 5].map((at) => {
    const from = Number.parseInt(fill.slice(at, at + 2), 16)
    return Math.round(from + (to - from) * share)
      .toString(16)
      .padStart(2, '0')
  })
  return `#${mixed.join('')}`
}
function lineOf({ colour, width, dash }: Border): Mark['at'] {
  const long = Math.max(width, 1)
  return {
    stroke: colour,
    'stroke-width': width,
    'stroke-linejoin': 'round',
    ...(dash === 'dashed' ? { 'stroke-dasharray': `${long * 4} ${long * 3}` } : {}),
    ...(dash === 'dotted' ? { 'stroke-dasharray': `0 ${long * 2.5}`, 'stroke-linecap': 'round' } : {}),
  }
}
export const headLine: Border = { colour: '#cbd2db', width: 1, dash: 'solid' }
/** Behind the name of a lane, a little darker than the lane or lighter than a dark one. */
export const headFill = (fill: string): string => shaded(fill, isDark(fill) ? 'lightenLess' : 'darkenFaintly')
/** The shape of a frame without its label, and the path that its label stays in. */
export function shapeMarks({ width, height, style, entity, lane, ...content }: Shaped): {
  readonly marks: readonly Mark[]
  /** The border alone, to draw once more over a table that fills its frame. */
  readonly edge: readonly Mark[]
  readonly clip: string | undefined
  /** The path in which a press is on the shape, or nothing for the whole box. */
  readonly inside: string | undefined
} {
  const look = style ?? plain,
    border = borderOf(look),
    head = entity === 'sequence' ? Math.min(40, height) : height
  const { outlines, silhouette } = shapeIn(look, width, head, border?.width, contentName(content) !== undefined)
  const marks: Mark[] = outlines.flatMap(({ d, fill, stroke }) => {
    const inside = shaded(look.fill, fill),
      line = stroke && border !== undefined ? lineOf(border) : { stroke: 'none' }
    return inside === 'none' && line.stroke === 'none' ? [] : [{ tag: 'path', at: { d, fill: inside, ...line } }]
  })
  if (entity === 'sequence' && height > head)
    marks.push({
      tag: 'line',
      isOutside: true,
      at: { x1: width / 2, y1: head, x2: width / 2, y2: height, 'stroke-dasharray': '5 3', stroke: look.colour },
    })
  if (lane !== undefined)
    marks.push({
      tag: 'rect',
      at: {
        x: 0,
        y: 0,
        ...laneHead({ width, height, lane }),
        fill: headFill(look.fill),
        ...lineOf(border ?? headLine),
      },
    })
  const edge = marks.map((mark) => ({ ...mark, at: { ...mark.at, fill: 'none' } }))
  // Text on a shape that somebody drew may reach over its edge, as it does in PowerPoint.
  const { isLabelWider = look.outline !== undefined }: ShapeKind = shapeKinds[look.preset],
    clip = isLabelWider ? undefined : silhouette
  return { marks, edge, clip, inside: look.outline === undefined ? clip : silhouette }
}
