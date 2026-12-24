import {
  type PathDefinition,
  type PathShade,
  type ShapeOutline,
  shapeGeometry,
  shapePath,
} from '../../drawing/layout/shape-path.ts'
import { insidePath, mostOutline, outlineBox, pathArea } from '../../model/shape.ts'
import { at, attribute, childrenOf, type Element, elementsOf, flagAt } from '../../xml/element.ts'
import type { Place } from './places.ts'
import { perUnit } from './shape-looks.ts'

/** Some paths of one shape that are filled alike, as the outline of a frame. */
export interface FreeOutline {
  readonly outline: string
  readonly fill: PathShade
  readonly hasLine: boolean
}
type Point = readonly [x: number, y: number]
interface Step {
  readonly letter: string
  readonly points: readonly Point[]
}

const guidesIn = (form: Element, list: string): string =>
  childrenOf(at(form, list), 'a:gd')
    .map((one) => `${attribute(one, 'name')} ${attribute(one, 'fmla')}`)
    .join(';')
const letters: Readonly<Record<string, string>> = {
  'a:moveTo': 'M',
  'a:lnTo': 'L',
  'a:cubicBezTo': 'C',
  'a:quadBezTo': 'Q',
  'a:close': 'Z',
}
const shades = new Set<string>(['none', 'lighten', 'lightenLess', 'darken', 'darkenLess'] satisfies PathShade[])
function pathIn(path: Element): PathDefinition {
  const side = (name: string) => Number(attribute(path, name) ?? 0) || 0
  const steps = elementsOf(path).flatMap((step) => {
    if (step.name === 'a:arcTo')
      return `A ${['wR', 'hR', 'stAng', 'swAng'].map((name) => attribute(step, name) ?? '0').join(' ')}`
    const letter = letters[step.name],
      points = childrenOf(step, 'a:pt').map((one) => `${attribute(one, 'x') ?? 0} ${attribute(one, 'y') ?? 0}`)
    return letter === undefined ? [] : [letter, ...points].join(' ')
  })
  const fill = attribute(path, 'fill') ?? 'norm'
  return {
    steps: steps.join(';'),
    width: side('w'),
    height: side('h'),
    fill: shades.has(fill) ? (fill as PathShade) : 'norm',
    stroke: flagAt(path, 'stroke') !== false,
  }
}

/** The steps of each line in a path of the shape library, in the box of an outline and mirrored as the shape is. */
function linesOf(path: string, { flipX, flipY }: Place, width: number, height: number): readonly (readonly Step[])[] {
  const lines: Step[][] = [],
    on = (value: number, whole: number, isFlipped: boolean): number => {
      const share = whole < 1 ? 0.5 : value / whole,
        there = Math.round((isFlipped ? 1 - share : share) * outlineBox)
      return Math.min(99_999, Math.max(-99_999, there)) + 0
    }
  let here: Point = [0, 0]
  for (const [, letter = '', rest = ''] of path.matchAll(/([MLCQZ])([^MLCQZ]*)/g)) {
    const numbers = rest.match(/-?[\d.]+(?:e-?\d+)?/g)?.map(Number) ?? [],
      points = Array.from(
        { length: numbers.length / 2 },
        (_, i): Point => [on(numbers[2 * i] ?? 0, width, flipX), on(numbers[2 * i + 1] ?? 0, height, flipY)],
      )
    if (letter === 'M') lines.push([])
    const [middle, end] = points
    if (letter === 'Q' && middle !== undefined && end !== undefined) {
      const near = ([x, y]: Point): Point => [
        Math.round(x + (middle[0] - x) * (2 / 3)),
        Math.round(y + (middle[1] - y) * (2 / 3)),
      ]
      lines.at(-1)?.push({ letter: 'C', points: [near(here), near(end), end] })
    } else lines.at(-1)?.push({ letter, points })
    here = points.at(-1) ?? here
  }
  return lines.filter((line) => line.some(({ letter }) => letter === 'L' || letter === 'C'))
}
const written = (line: readonly Step[]): string =>
  line.map(({ letter, points }) => letter + points.map(([x, y]) => `${x} ${y}`).join(' ')).join('')
function backwards(line: readonly Step[]): readonly Step[] {
  const steps = line.filter(({ letter }) => letter !== 'Z'),
    last = steps.at(-1)?.points.at(-1)
  if (last === undefined) return line
  const back = steps.slice(1).map(({ letter, points }, at): Step => {
    const from = steps[at]?.points.at(-1) ?? last
    return { letter, points: [...points.slice(0, -1).toReversed(), from] }
  })
  return [{ letter: 'M', points: [last] }, ...back.toReversed(), ...line.filter(({ letter }) => letter === 'Z')]
}
/**
 * PowerPoint leaves a hole wherever one line of a path lies in another. A board does so only if the inner one goes the
 * other way round, so each line is turned to go the way that its depth asks for.
 */
function withHoles(lines: readonly (readonly Step[])[]): readonly string[] {
  const paths = lines.map(written)
  if (paths.length < 2 || paths.length > 400) return paths
  return lines.map((line, index) => {
    const path = paths[index] ?? '',
      [x, y] = line[0]?.points[0] ?? [0, 0],
      depth = paths.filter((other, at) => at !== index && insidePath(other, x, y)).length
    return pathArea(path) > 0 === (depth % 2 === 0) ? path : written(backwards(line))
  })
}

/** Paths that are filled alike are one outline, so that a line in another one is a hole. */
function outlinesOf(paths: readonly ShapeOutline[], place: Place): readonly FreeOutline[] | undefined {
  const all: { readonly lines: (readonly Step[])[]; readonly fill: PathShade; readonly hasLine: boolean }[] = []
  for (const { path, fill, stroke: hasLine } of paths) {
    const lines = linesOf(path, place, place.width * perUnit, place.height * perUnit),
      last = all.at(-1)
    if (lines.length === 0 || (fill === 'none' && !hasLine)) continue
    if (last?.fill === fill && last.hasLine === hasLine) last.lines.push(...lines)
    else all.push({ lines: [...lines], fill, hasLine })
  }
  const outlines = all.map(({ lines, ...rest }) => ({ ...rest, outline: withHoles(lines).join('') }))
  return outlines.length === 0 || outlines.some(({ outline }) => outline.length > mostOutline) ? undefined : outlines
}
/** What somebody drew freely, or nothing if there is nothing to see or more than a frame can hold. */
export function freeOutlines(form: Element, place: Place): readonly FreeOutline[] | undefined {
  const { paths } = shapeGeometry(
    {
      adjust: guidesIn(form, 'a:avLst'),
      guides: guidesIn(form, 'a:gdLst'),
      paths: childrenOf(at(form, 'a:pathLst'), 'a:path').map(pathIn),
    },
    place.width * perUnit,
    place.height * perUnit,
  )
  return outlinesOf(paths, place)
}
/** A shape or a line of the shape library as the file has it, with the places of its handles. */
export function libraryOutlines(form: Element | undefined, name: string, place: Place) {
  const handles = childrenOf(at(form, 'a:avLst'), 'a:gd').flatMap((one) => {
    const value = Number(/^val (-?\d+)$/.exec(attribute(one, 'fmla') ?? '')?.[1])
    return Number.isFinite(value) ? [[attribute(one, 'name') ?? '', value] as const] : []
  })
  const shape = shapePath(name, place.width * perUnit, place.height * perUnit, Object.fromEntries(handles))
  return shape && outlinesOf(shape.paths, place)
}
