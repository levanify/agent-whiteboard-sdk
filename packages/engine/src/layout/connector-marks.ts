import { labelGround, labelsOf } from './line-labels.ts'
import { type Route, semanticLabels } from './routes.ts'

/** One SVG element from the start of the line, so the editor and the SVG export draw the same thing. */
export interface ConnectorMark {
  readonly tag: 'path' | 'text' | 'rect' | 'g'
  readonly at: Readonly<Record<string, string | number>>
  readonly text?: string
  readonly inside?: readonly ConnectorMark[]
  /** A colour chosen to go with another one, and not with the board. */
  readonly isGround?: true
  /** The dots of a flow. On the screen they move by this much again and again, and everywhere else they stand still. */
  readonly moves?: { readonly speed: NonNullable<Route['look']['flow']>; readonly by: number; readonly isBack: boolean }
}
const ink = '#192738',
  paper = '#ffffff',
  lineHeight = 1.25

/** Dots a little wider than the line. They go where its only head points, and else from its start to its end. */
function flowing({ arrow, look }: Route): readonly ConnectorMark[] {
  const { flow, width, colour, fromHead, toHead } = look
  if (flow === undefined) return []
  const by = Math.max(32, width * 8)
  return [
    {
      tag: 'path',
      at: {
        d: arrow.path,
        stroke: colour,
        'stroke-width': width * 1.5 + 3,
        'stroke-linecap': 'round',
        'stroke-dasharray': `0 ${by}`,
        'stroke-dashoffset': by / 2,
        fill: 'none',
      },
      moves: { speed: flow, by, isBack: fromHead !== 'none' && toHead === 'none' },
    },
  ]
}
/** The line itself, its dots and its heads. */
export function strokeMarks(route: Route): readonly ConnectorMark[] {
  const { arrow, look } = route,
    { width, colour } = look
  const pattern = {
    solid: {},
    dashed: { 'stroke-dasharray': `${width * 4} ${width * 3}` },
    dotted: { 'stroke-dasharray': `0 ${width * 2.5}`, 'stroke-linecap': 'round' },
    dashDot: { 'stroke-dasharray': `${width * 4} ${width * 2.5} ${width} ${width * 2.5}` },
  }[look.dash]
  return [
    {
      tag: 'path',
      at: {
        d: arrow.path,
        stroke: colour,
        'stroke-width': width,
        'stroke-linejoin': 'round',
        fill: 'none',
        ...pattern,
      },
    },
    ...flowing(route),
    ...arrow.heads.map(
      ({ path, look: head }): ConnectorMark => ({
        tag: 'path',
        at:
          head === 'filled'
            ? { d: path, fill: colour }
            : {
                d: path,
                fill: head === 'open' ? paper : 'none',
                stroke: colour,
                'stroke-width': width,
                'stroke-linejoin': 'round',
              },
      }),
    ),
  ]
}
/** What a connector is drawn with. What is see-through is one group, so that its parts do not show through each other. */
export function connectorMarks(route: Route): readonly ConnectorMark[] {
  const { look, origin } = route,
    strokes = strokeMarks(route),
    { labelFill } = look,
    hasGround = labelFill !== undefined && labelFill !== 'none'
  // The letters have a rim, so that they can be read on the line itself.
  const written = (x: number, y: number, size: number, fill: string, text: string, rim = true): ConnectorMark => ({
    tag: 'text',
    at: {
      x,
      y,
      'text-anchor': 'middle',
      'font-family': 'Arial',
      'font-size': size,
      fill,
      ...(rim ? { stroke: paper, 'stroke-width': size / 3, 'stroke-linejoin': 'round', 'paint-order': 'stroke' } : {}),
    },
    text,
  })
  return [
    ...(look.opacity === 1 ? strokes : [{ tag: 'g' as const, at: { opacity: look.opacity }, inside: strokes }]),
    ...semanticLabels(route).map(({ x, y, text }) => written(x, y, 12, ink, text)),
    ...labelsOf(route).flatMap(({ x, y, text }) => {
      const lines = text.split('\n'),
        first = y - origin.y - ((lines.length - 1) / 2) * look.labelSize * lineHeight + look.labelSize * 0.35
      const letters = lines.map((line, i) => ({
        ...written(
          x - origin.x,
          first + i * look.labelSize * lineHeight,
          look.labelSize,
          look.labelColour,
          line,
          labelFill === undefined,
        ),
        ...(hasGround ? { isGround: true as const } : {}),
      }))
      if (!hasGround) return letters
      const room = labelGround({ x: x - origin.x, y: y - origin.y, text }, look)
      return [{ tag: 'rect' as const, at: { ...room, rx: 4, fill: labelFill }, isGround: true as const }, ...letters]
    }),
  ]
}
