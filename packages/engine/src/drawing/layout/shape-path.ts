import type { Frame } from '../model/drawing.ts'
import { shapes } from './shapes.data.ts'
import { cosine, degreesTo, sine, tangent } from './turning.ts'

export type PathShade = 'norm' | 'none' | 'lighten' | 'lightenLess' | 'darken' | 'darkenLess'
export interface PathDefinition {
  readonly steps: string
  readonly width?: number
  readonly height?: number
  readonly fill?: PathShade
  readonly stroke?: boolean
}
export interface ShapeDefinition {
  readonly adjust?: string
  readonly guides?: string
  readonly frame?: string
  readonly connections?: string
  readonly handles?: string
  readonly paths: readonly PathDefinition[]
}
export interface ShapeOutline {
  readonly path: string
  readonly fill: PathShade
  readonly stroke: boolean
}
export interface Connection {
  readonly x: number
  readonly y: number
  readonly angle: number
}
export interface HandleWay {
  readonly adjustment: string
  readonly least: number
  readonly most: number
}
export interface ShapeHandle {
  readonly kind: 'xy' | 'polar'
  readonly x: number
  readonly y: number
  readonly first: HandleWay | undefined
  readonly second: HandleWay | undefined
}
export interface ShapeGeometry {
  readonly paths: readonly ShapeOutline[]
  readonly textFrame: Frame
  readonly connections: readonly Connection[]
  readonly handles: readonly ShapeHandle[]
}
export type Adjustments = Readonly<Record<string, number>>

const perDegree = 60_000
const parts = (list: string | undefined): readonly string[] =>
  list === undefined || list === '' ? [] : list.split(';')
const tidy = (n: number): number => Math.round(n * 1000) / 1000

class Guides {
  readonly #known: Map<string, number>
  constructor(width: number, height: number) {
    const short = Math.min(width, height),
      turn = 360 * perDegree
    this.#known = new Map([
      ['w', width],
      ['h', height],
      ['l', 0],
      ['t', 0],
      ['r', width],
      ['b', height],
      ['hc', width / 2],
      ['vc', height / 2],
      ['ss', short],
      ['ls', Math.max(width, height)],
      ['cd2', turn / 2],
      ['cd3', turn / 3],
      ['cd4', turn / 4],
      ['cd8', turn / 8],
      ['3cd4', (turn * 3) / 4],
      ['3cd8', (turn * 3) / 8],
      ['5cd8', (turn * 5) / 8],
      ['7cd8', (turn * 7) / 8],
    ])
    for (let n = 2; n <= 32; n++) {
      this.#known.set(`wd${n}`, width / n)
      this.#known.set(`hd${n}`, height / n)
      this.#known.set(`ssd${n}`, short / n)
    }
  }
  readonly put = (name: string, value: number): void => {
    this.#known.set(name, value)
  }
  readonly of = (word: string | undefined): number => {
    const known = word === undefined ? 0 : (this.#known.get(word) ?? Number(word))
    return Number.isFinite(known) ? known : 0
  }
  readonly work = (formula: string): number => {
    const [how, ...words] = formula.split(' '),
      a = this.of(words[0]),
      b = this.of(words[1]),
      c = this.of(words[2])
    switch (how) {
      case 'val':
        return a
      case '*/':
        return c === 0 ? 0 : (a * b) / c
      case '+-':
        return a + b - c
      case '+/':
        return c === 0 ? 0 : (a + b) / c
      case '?:':
        return a > 0 ? b : c
      case 'abs':
        return Math.abs(a)
      case 'min':
        return Math.min(a, b)
      case 'max':
        return Math.max(a, b)
      case 'pin':
        return b < a ? a : b > c ? c : b
      case 'mod':
        return Math.sqrt(a * a + b * b + c * c)
      case 'sqrt':
        return Math.sqrt(Math.max(0, a))
      case 'sin':
        return a * sine(b / perDegree)
      case 'cos':
        return a * cosine(b / perDegree)
      case 'tan':
        return a * tangent(b / perDegree)
      case 'at2':
        return degreesTo(a, b) * perDegree
      case 'cat2':
        return a * cosine(degreesTo(b, c))
      case 'sat2':
        return a * sine(degreesTo(b, c))
      case undefined:
      default:
        return 0
    }
  }
}

export const presetShape = (name: string): ShapeDefinition | undefined => shapes.get(name)
export function shapePath(
  preset: string,
  width: number,
  height: number,
  adjustments: Adjustments = {},
): ShapeGeometry | undefined {
  const shape = shapes.get(preset)
  return shape === undefined ? undefined : shapeGeometry(shape, width, height, adjustments)
}
export function shapeGeometry(
  shape: ShapeDefinition,
  width: number,
  height: number,
  adjustments: Adjustments = {},
): ShapeGeometry {
  const guides = new Guides(width, height),
    define = (text: string): void => {
      const space = text.indexOf(' ')
      guides.put(text.slice(0, space), guides.work(text.slice(space + 1)))
    }
  for (const text of parts(shape.adjust)) {
    const name = text.slice(0, text.indexOf(' ')),
      own = adjustments[name]
    if (own === undefined) define(text)
    else guides.put(name, own)
  }
  parts(shape.guides).forEach(define)
  const [left, top, right, bottom] = (shape.frame ?? 'l t r b').split(' ').map(guides.of)
  return {
    paths: shape.paths.map((p) => ({
      path: outline(p, guides, width, height),
      fill: p.fill ?? 'norm',
      stroke: p.stroke ?? true,
    })),
    textFrame: {
      x: left ?? 0,
      y: top ?? 0,
      width: Math.max(0, (right ?? width) - (left ?? 0)),
      height: Math.max(0, (bottom ?? height) - (top ?? 0)),
    },
    connections: parts(shape.connections).map((text) => {
      const [angle, x, y] = text.split(' ').map(guides.of)
      return { x: x ?? 0, y: y ?? 0, angle: (angle ?? 0) / perDegree }
    }),
    handles: parts(shape.handles).map((text) => handle(text.split(' '), guides)),
  }
}
function handle([kind, a, aLeast, aMost, b, bLeast, bMost, x, y]: readonly string[], guides: Guides): ShapeHandle {
  const way = (name: string | undefined, least: string | undefined, most: string | undefined): HandleWay | undefined =>
    name === undefined || name === '-'
      ? undefined
      : { adjustment: name, least: guides.of(least), most: guides.of(most) }
  return {
    kind: kind === 'polar' ? 'polar' : 'xy',
    x: guides.of(x),
    y: guides.of(y),
    first: way(a, aLeast, aMost),
    second: way(b, bLeast, bMost),
  }
}
function outline(
  { steps, width, height }: PathDefinition,
  guides: Guides,
  fullWidth: number,
  fullHeight: number,
): string {
  const across = width === undefined || width === 0 ? 1 : fullWidth / width,
    down = height === undefined || height === 0 ? 1 : fullHeight / height
  let path = '',
    x = 0,
    y = 0,
    startX = 0,
    startY = 0
  for (const step of parts(steps)) {
    const [letter = '', ...words] = step.split(' '),
      at = words.map(guides.of)
    if (letter === 'Z') {
      path += 'Z'
      x = startX
      y = startY
      continue
    }
    if (letter === 'A') {
      const [wide = 0, high = 0, from = 0, sweep = 0] = at,
        arc = arcFrom(x, y, wide, high, from / perDegree, sweep / perDegree, across, down)
      path += arc.path
      x = arc.x
      y = arc.y
      continue
    }
    path += letter
    for (let i = 0; i + 1 < at.length; i += 2) {
      x = (at[i] ?? 0) * across
      y = (at[i + 1] ?? 0) * down
      path += `${i > 0 ? ' ' : ''}${tidy(x)} ${tidy(y)}`
    }
    if (letter === 'M') {
      startX = x
      startY = y
    }
  }
  return path
}
function onEllipse(angle: number, wide: number, high: number): number {
  const turns = Math.floor((angle + 180) / 360),
    base = angle - turns * 360,
    found = degreesTo(high * cosine(base), wide * sine(base))
  return turns * 360 + (found - base > 180 ? found - 360 : base - found > 180 ? found + 360 : found)
}
/** The angles are those of the ellipse before it is stretched with the rest of its path. */
function arcFrom(
  x: number,
  y: number,
  ownWide: number,
  ownHigh: number,
  angle: number,
  sweep: number,
  across: number,
  down: number,
): { readonly path: string; readonly x: number; readonly y: number } {
  const wide = ownWide * across,
    high = ownHigh * down
  if (wide <= 0 || high <= 0 || sweep === 0) return { path: '', x, y }
  const from = onEllipse(angle, ownWide, ownHigh),
    full = Math.abs(sweep) >= 360 ? 360 * Math.sign(sweep) : onEllipse(angle + sweep, ownWide, ownHigh) - from,
    count = Math.max(1, Math.ceil(Math.abs(full) / 90 - 1e-9)),
    each = full / count,
    reach = (4 / 3) * tangent(each / 4)
  const centreX = x - wide * cosine(from),
    centreY = y - high * sine(from)
  let path = '',
    endX = x,
    endY = y
  for (let i = 0; i < count; i++) {
    const a = from + each * i,
      b = a + each,
      cosA = cosine(a),
      sinA = sine(a),
      cosB = cosine(b),
      sinB = sine(b)
    endX = centreX + wide * cosB
    endY = centreY + high * sinB
    path += `C${tidy(centreX + wide * (cosA - reach * sinA))} ${tidy(centreY + high * (sinA + reach * cosA))} ${tidy(centreX + wide * (cosB + reach * sinB))} ${tidy(centreY + high * (sinB - reach * cosB))} ${tidy(endX)} ${tidy(endY)}`
  }
  return { path, x: endX, y: endY }
}
