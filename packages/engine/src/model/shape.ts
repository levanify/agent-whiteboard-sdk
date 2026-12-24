import { type PathShade, shapePath } from '../drawing/layout/shape-path.ts'
import type { Frame } from './frame.ts'
import { type Preset, type ShapeKind, shapeKinds } from './shape-kinds.ts'
import type { Style } from './style.ts'

export { type Preset, presets, type ShapeKind, shapeGroups, shapeKinds } from './shape-kinds.ts'

export interface Outline {
  readonly d: string
  readonly fill: PathShade
  readonly stroke: boolean
}
interface Box {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}
export interface Shape {
  readonly outlines: readonly Outline[]
  /** Where the label goes. */
  readonly text: Box
  /** The filled part as one path, or nothing if that is the whole box. */
  readonly silhouette: string | undefined
}

/** A path from the library, moved and then scaled. Its numbers come in pairs of x and y. */
export const movedPath = (path: string, x: number, y: number, scale = 1): string =>
  path.replace(
    /(-?[\d.]+(?:e-?\d+)?) (-?[\d.]+(?:e-?\d+)?)/g,
    (_, across: string, down: string) => `${(Number(across) + x) * scale} ${(Number(down) + y) * scale}`,
  )

/** Which way round something is: mirrored left to right, upside down, or both. */
export interface Flips {
  readonly flipX?: boolean | undefined
  readonly flipY?: boolean | undefined
}
/** A path or a box in a box of this size, the other way round. */
const mirrored = (path: string, width: number, height: number, { flipX, flipY }: Flips): string =>
  path.replace(
    /(-?[\d.]+(?:e-?\d+)?) (-?[\d.]+(?:e-?\d+)?)/g,
    (_, x: string, y: string) => `${flipX ? width - Number(x) : x} ${flipY ? height - Number(y) : y}`,
  )
const even = new Map<string, boolean>()
/** Whether a shape looks the same after this. An ellipse does, an arrow to the right does not. */
export function isEven(preset: Preset, axis: 'x' | 'y'): boolean {
  const key = `${preset}/${axis}`,
    known = even.get(key)
  if (known !== undefined) return known
  const spots = shapeIn({ preset }, 100, 100).outlines.flatMap(({ d }) => corners(d).flat()),
    isThere = (x: number, y: number) => spots.some(([a, b]) => Math.abs(a - x) < 0.5 && Math.abs(b - y) < 0.5),
    result = spots.every(([x, y]) => (axis === 'x' ? isThere(100 - x, y) : isThere(x, 100 - y)))
  even.set(key, result)
  return result
}
/** How long an outline of its own can be, and the box that it is written in. */
export const mostOutline = 100_000
export const outlineBox = 10_000
/** An outline stretched over a box. Its numbers come in pairs of x and y. */
const stretched = (outline: string, inset: number, width: number, height: number): string =>
  outline.replace(
    /(-?\d+) (-?\d+)/g,
    (_, across: string, down: string) =>
      `${inset + (Number(across) / outlineBox) * width} ${inset + (Number(down) / outlineBox) * height}`,
  )

/** What fills its frame, such as a table or a card, gets small corners, so that they cut nothing off. */
export function adjustOf(preset: Preset, width: number, height: number, isFilled: boolean): ShapeKind['adjust'] {
  const kind: ShapeKind = shapeKinds[preset]
  return isFilled && preset === 'rounded'
    ? { adj: Math.min(1 / 6, 8 / Math.min(width, height)) * 100_000 }
    : kind.adjust
}
/** The outline of a shape in a box, drawn far enough inside it that its border does not stick out. */
export function shapeIn(
  { preset, outline, ...flips }: Pick<Style, 'preset' | 'outline'> & Flips,
  width: number,
  height: number,
  border = 0,
  isFilled = false,
): Shape {
  const kind: ShapeKind = shapeKinds[preset],
    inset = Math.min(border / 2, width / 4, height / 4)
  const { flipX = false, flipY = false } = flips,
    isFlipped = flipX || flipY
  if (outline !== undefined) {
    const straight = stretched(outline, inset, width - 2 * inset, height - 2 * inset),
      d = isFlipped ? mirrored(straight, width, height, flips) : straight
    return {
      outlines: [{ d, fill: 'norm', stroke: true }],
      text: { x: inset, y: inset, width: width - 2 * inset, height: height - 2 * inset },
      silhouette: d,
    }
  }
  const adjust = adjustOf(preset, width, height, isFilled)
  const found = shapePath(kind.drawn, width - 2 * inset, (height - 2 * inset) * (kind.tall ?? 1), adjust)
  if (found === undefined) throw new Error(`The shape library has no ${kind.drawn}`)
  const outlines = found.paths.map(({ path, fill, stroke }) => {
    const d = movedPath(path, inset, inset)
    return { d: isFlipped ? mirrored(d, width, height, flips) : d, fill, stroke }
  })
  const { x, y, width: across, height: down } = found.textFrame,
    left = x + inset,
    top = y + inset
  return {
    outlines,
    text: {
      x: flipX ? width - left - across : left,
      y: flipY ? height - top - down : top,
      width: across,
      height: down,
    },
    silhouette:
      kind.drawn === 'rect'
        ? undefined
        : outlines
            .filter((outline) => outline.fill !== 'none')
            .map((outline) => outline.d)
            .join(''),
  }
}

/** How far the title of a section reaches above its frame. */
export const titleHeight = ({ style }: Pick<Frame, 'style'>): number =>
  style?.preset === 'section' ? style.size * 1.25 + 6 : 0

export type Point = readonly [x: number, y: number]
/** The points along each part of a path, close together where it is bent. */
export function corners(path: string): readonly (readonly Point[])[] {
  const parts: Point[][] = []
  for (const [, letter, numbers = ''] of path.matchAll(/([MLCQZ])([^MLCQZ]*)/g)) {
    const n = numbers.match(/-?[\d.]+(?:e-?\d+)?/g)?.map(Number) ?? [],
      to = (at: number): Point => [n[at] ?? 0, n[at + 1] ?? 0]
    if (letter === 'M') parts.push([])
    const part = parts.at(-1)
    if (part === undefined || letter === 'Z') continue
    if (letter === 'M' || letter === 'L') for (let i = 0; i < n.length; i += 2) part.push(to(i))
    const bend = letter === 'C' ? 6 : letter === 'Q' ? 4 : 0
    for (let i = 0; bend > 0 && i < n.length; i += bend) {
      const [x, y] = part.at(-1) ?? to(i),
        a = to(i),
        b = to(i + bend - 4),
        end = to(i + bend - 2)
      for (let step = 1; step <= 12; step++) {
        const t = step / 12,
          u = 1 - t
        const mix = (from: number, one: number, two: number, last: number): number =>
          bend === 6
            ? u ** 3 * from + 3 * u * u * t * one + 3 * u * t * t * two + t ** 3 * last
            : u * u * from + 2 * u * t * one + t * t * last
        part.push([mix(x, a[0], b[0], end[0]), mix(y, a[1], b[1], end[1])])
      }
    }
  }
  return parts
}
/** How much a path goes around, above 0 if it goes the way of a clock. */
export const pathArea = (path: string): number =>
  corners(path).reduce(
    (all, part) =>
      part.reduce((sum, [x, y], i) => {
        const [nextX, nextY] = part[(i + 1) % part.length] ?? [x, y]
        return sum + (x * nextY - nextX * y) / 2
      }, all),
    0,
  )
/** Whether a point is in the filled part of a path, by the rule that browsers use. */
export function insidePath(path: string, x: number, y: number): boolean {
  let turns = 0
  for (const part of corners(path))
    for (const [i, [ax, ay]] of part.entries()) {
      const [bx, by] = part[(i + 1) % part.length] ?? [ax, ay],
        side = (bx - ax) * (y - ay) - (x - ax) * (by - ay)
      if (ay <= y && by > y && side > 0) turns++
      if (ay > y && by <= y && side < 0) turns--
    }
  return turns !== 0
}
/** How far it is from a point to a path, going this way. If it goes past, as between two bars, to where the path begins. */
export function farTo(path: string, [x, y]: Point, [across, down]: Point): number {
  let least: number | undefined,
    begins = Infinity
  for (const part of corners(path))
    for (const [i, [ax, ay]] of part.entries()) {
      const [bx, by] = part[(i + 1) % part.length] ?? [ax, ay],
        slant = across * (by - ay) - down * (bx - ax)
      begins = Math.min(begins, (ax - x) * across + (ay - y) * down)
      if (Math.abs(slant) < 1e-9) continue
      const far = ((ax - x) * (by - ay) - (ay - y) * (bx - ax)) / slant,
        share = ((ax - x) * down - (ay - y) * across) / slant
      if (far >= 0 && share >= -1e-9 && share <= 1 + 1e-9 && (least === undefined || far < least)) least = far
    }
  return least ?? begins
}
