import { presetShape } from '../../drawing/layout/shape-path.ts'
import { isEven, type Preset, type ShapeKind, shapeKinds } from '../../model/shape.ts'
import { at, attribute, child, childrenOf, type Element, elementsOf, numberAt } from '../../xml/element.ts'
import type { Notes } from '../notes.ts'
import { type Colour, colourIn, type Palette } from './colours.ts'

/** One board unit is one pixel of 1/96 inch. */
export const perUnit = 9_525

export type Fill = Colour | 'none' | { readonly picture: Element }
export interface Border {
  readonly colour: string
  readonly width: number
  readonly dash: 'solid' | 'dashed' | 'dotted'
  readonly fromHead: Head
  readonly toHead: Head
}
type Head = 'none' | 'arrow' | 'triangle' | 'circle' | 'diamond'

const fills = new Set(['a:noFill', 'a:solidFill', 'a:gradFill', 'a:blipFill', 'a:pattFill', 'a:grpFill'])
/** Patterns of few dots or lines. From afar they have the colour that is behind them. */
const thin = /^(?:lt|nar|dot|open|lgGrid$|smGrid$|dash|pct(?:5|[1-4]\d)$|horz$|vert$|cross$|upDiag$|dnDiag$|diagCross$)/
/** What is said about the fill in an element, or nothing if that comes from somewhere else. */
export function fillIn(holder: Element | undefined, palette: Palette, notes: Notes, own?: string): Fill | undefined {
  const one = holder && elementsOf(holder).find(({ name }) => fills.has(name))
  switch (one?.name) {
    case 'a:noFill':
      return 'none'
    case 'a:solidFill':
      return colourIn(one, palette, own)
    case 'a:blipFill':
      return { picture: one }
    case 'a:gradFill': {
      const stops = elementsOf(child(one, 'a:gsLst') ?? one).flatMap((stop) => colourIn(stop, palette, own) ?? []),
        middle = stops[Math.floor((stops.length - 1) / 2)]
      if (middle !== undefined && middle.solidity > 0)
        notes.add('A fill that goes from one colour to another is one colour')
      return middle
    }
    case 'a:pattFill':
      notes.add('A pattern became one colour')
      return (
        (thin.test(attribute(one, 'prst') ?? '') ? colourIn(child(one, 'a:bgClr'), palette, own) : undefined) ??
        colourIn(child(one, 'a:fgClr'), palette, own)
      )
    default:
      return undefined
  }
}
/** The fill that a shape takes from the styles of its theme. */
export function themeFill(style: Element | undefined, palette: Palette): Fill | undefined {
  const from = child(style, 'a:fillRef') ?? child(style, 'p:fillRef')
  if (from === undefined) return undefined
  return attribute(from, 'idx') === '0' ? 'none' : colourIn(from, palette)
}

const headOf = (end: Element | undefined): Head | undefined =>
  end === undefined
    ? undefined
    : ((
        {
          none: 'none',
          arrow: 'arrow',
          triangle: 'triangle',
          stealth: 'triangle',
          oval: 'circle',
          diamond: 'diamond',
        } as const
      )[attribute(end, 'type') ?? 'none'] ?? 'triangle')
/** The border or the line itself. The first element that says something wins. */
export function borderFrom(
  lines: readonly (Element | undefined)[],
  style: Element | undefined,
  palette: Palette,
  notes: Notes,
): Border | undefined {
  const said = lines.filter((one) => one !== undefined),
    first = <Value>(read: (line: Element) => Value | undefined): Value | undefined => {
      for (const line of said) {
        const value = read(line)
        if (value !== undefined) return value
      }
      return undefined
    }
  const from = child(style, 'a:lnRef') ?? child(style, 'p:lnRef'),
    fromTheme = from === undefined || attribute(from, 'idx') === '0' ? undefined : colourIn(from, palette),
    fill = first((line) => fillIn(line, palette, notes, fromTheme?.hex)) ?? fromTheme
  if (fill === undefined || fill === 'none' || 'picture' in fill || fill.solidity === 0) return undefined
  const dash = first((line) => attribute(child(line, 'a:prstDash'), 'val')) ?? 'solid'
  return {
    colour: fill.hex,
    width: Math.min(100, Math.max(0.25, (first((line) => numberAt(line, 'w')) ?? 9_525) / perUnit)),
    dash: dash === 'solid' ? 'solid' : /^(?:sysDot|dot)$/.test(dash) ? 'dotted' : 'dashed',
    fromHead: first((line) => headOf(child(line, 'a:headEnd'))) ?? 'none',
    toHead: first((line) => headOf(child(line, 'a:tailEnd'))) ?? 'none',
  }
}

const own = new Map<string, Preset>()
// A callout with its tail elsewhere would have another box on a board. It stays as it is drawn.
for (const [preset, kind] of Object.entries(shapeKinds) as [Preset, ShapeKind][])
  if (!own.has(kind.drawn) && (kind.tall === undefined || preset === 'callout')) own.set(kind.drawn, preset)
/** Shapes that a board has under another name, or nearly has. */
const near: Readonly<Record<string, Preset>> = {
  flowChartProcess: 'rect',
  flowChartAlternateProcess: 'rounded',
  flowChartDecision: 'diamond',
  flowChartConnector: 'ellipse',
  flowChartMagneticDisk: 'cylinder',
  flowChartExtract: 'triangle',
  mathPlus: 'cross',
  actionButtonBlank: 'rect',
}
const mirrored: Partial<Record<Preset, Preset>> = {
  arrowRight: 'arrowLeft',
  arrowLeft: 'arrowRight',
  arrowUp: 'arrowDown',
  arrowDown: 'arrowUp',
  triangle: 'merge',
}
/** Whether its handles are where they always are at first. Rounded corners are all of one size on a board. */
function isUsual(form: Element | undefined, name: string): boolean {
  const usual = presetShape(name)?.adjust?.split(';') ?? []
  return (
    name === 'roundRect' ||
    childrenOf(at(form, 'a:avLst'), 'a:gd').every((one) =>
      usual.includes(`${attribute(one, 'name')} ${attribute(one, 'fmla')}`),
    )
  )
}
/** The shape of a board that is the same, if there is one. */
export function presetOf(form: Element | undefined, flipX: boolean, flipY: boolean): Preset | undefined {
  const said = attribute(form, 'prst') ?? 'rect',
    found = own.get(said) ?? near[said]
  if (found === undefined || !isUsual(form, said)) return undefined
  if (said === 'roundRect') {
    const corner = cornerOf(form)
    if (corner >= 0.4) return 'terminator'
    if (corner < 0.01) return 'rect'
    // The corners of a board have one size. Others are drawn.
    if (Math.abs(corner - 1 / 6) > 0.02) return undefined
  }
  const isAcross = found === 'arrowRight' || found === 'arrowLeft',
    isDown = found === 'arrowUp' || found === 'arrowDown' || found === 'triangle'
  if ((isAcross && flipX) || (isDown && flipY)) return mirrored[found] ?? found
  // The two ways round of a cloud can hardly be told apart.
  const isMirrored = flipX && found !== 'cloud' && !isEven(found, 'x')
  return isMirrored || (flipY && !isEven(found, 'y')) ? undefined : found
}
/** The radius of the corners as a share of the shorter side. */
export function cornerOf(form: Element | undefined): number {
  const said = attribute(form, 'prst')
  if (said === 'ellipse') return 0.5
  if (said !== 'roundRect') return 0
  const formula = attribute(at(form, 'a:avLst', 'a:gd'), 'fmla')
  return Math.min(0.5, Math.max(0, Number(/^val (\d+)$/.exec(formula ?? '')?.[1] ?? 16_667) / 100_000))
}
