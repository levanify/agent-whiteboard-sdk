import { cosine, degreesTo, sine } from './turning.ts'

export const headKinds = ['none', 'triangle', 'stealth', 'diamond', 'oval', 'arrow'] as const
export type HeadKind = (typeof headKinds)[number]
export type HeadSize = 'sm' | 'med' | 'lg'
export interface Head {
  readonly kind: HeadKind
  readonly width: HeadSize
  readonly length: HeadSize
}
export interface DrawnHead {
  readonly path: string
  readonly filled: boolean
}
export interface LineWithHeads {
  readonly path: string
  readonly heads: readonly DrawnHead[]
}
interface Point {
  readonly x: number
  readonly y: number
}
interface Step {
  readonly letter: string
  readonly points: readonly Point[]
}
const times = { sm: 2, med: 3, lg: 5 } as const,
  round = (n: number): number => Math.round(n * 1000) / 1000

function stepsOf(path: string): readonly Step[] {
  return [...path.matchAll(/([MLQCZ])([^MLQCZ]*)/g)].map(([, letter = '', rest = '']) => {
    const numbers = (rest.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number),
      points: Point[] = []
    for (let i = 0; i + 1 < numbers.length; i += 2) points.push({ x: numbers[i] ?? 0, y: numbers[i + 1] ?? 0 })
    return { letter, points }
  })
}
const written = (steps: readonly Step[]): string =>
  steps.map(({ letter, points }) => `${letter}${points.map((p) => `${round(p.x)} ${round(p.y)}`).join(' ')}`).join('')
const far = (a: Point, b: Point): number => Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y))
const along = (from: Point, to: Point, distance: number): Point => {
  const long = far(from, to)
  return long === 0
    ? from
    : { x: from.x + ((to.x - from.x) * distance) / long, y: from.y + ((to.y - from.y) * distance) / long }
}

export function withHeads(
  path: string,
  lineWidth: number,
  start: Head | undefined,
  end: Head | undefined,
): LineWithHeads {
  const steps = [...stepsOf(path)],
    heads: DrawnHead[] = []
  if (steps.some((s) => s.letter === 'Z') || steps.filter((s) => s.letter === 'M').length !== 1) return { path, heads }
  const last = steps.at(-1),
    first = steps[0],
    tip = last?.points.at(-1),
    before = last === undefined ? undefined : (last.points.at(-2) ?? steps.at(-2)?.points.at(-1))
  const beginning = first?.points[0],
    next = steps[1]?.points.find((p) => beginning !== undefined && far(p, beginning) > 0.001)
  if (end !== undefined && end.kind !== 'none' && last !== undefined && tip !== undefined && before !== undefined) {
    const made = head(end, tip, before, lineWidth)
    heads.push(made.drawn)
    steps[steps.length - 1] = {
      ...last,
      points: [...last.points.slice(0, -1), along(tip, before, Math.min(made.shorter, far(tip, before)))],
    }
  }
  if (start !== undefined && start.kind !== 'none' && beginning !== undefined && next !== undefined) {
    const made = head(start, beginning, next, lineWidth)
    heads.push(made.drawn)
    steps[0] = { letter: 'M', points: [along(beginning, next, Math.min(made.shorter, far(beginning, next)))] }
  }
  return { path: written(steps), heads }
}
function head(
  { kind, width, length }: Head,
  tip: Point,
  from: Point,
  lineWidth: number,
): { readonly drawn: DrawnHead; readonly shorter: number } {
  const size = Math.max(lineWidth, 2),
    long = size * times[length],
    half = (size * times[width]) / 2,
    angle = degreesTo(tip.x - from.x, tip.y - from.y),
    c = cosine(angle),
    s = sine(angle)
  const at = (back: number, aside: number): string =>
    `${round(tip.x - back * c - aside * s)} ${round(tip.y - back * s + aside * c)}`
  switch (kind) {
    case 'arrow':
      return {
        drawn: { path: `M${at(long, half)}L${at(0, 0)}L${at(long, -half)}`, filled: false },
        shorter: lineWidth / 2,
      }
    case 'stealth':
      return {
        drawn: { path: `M${at(0, 0)}L${at(long, half)}L${at(long * 0.6, 0)}L${at(long, -half)}Z`, filled: true },
        shorter: long * 0.55,
      }
    case 'diamond':
      return {
        drawn: { path: `M${at(long / 2, 0)}L${at(0, half)}L${at(-long / 2, 0)}L${at(0, -half)}Z`, filled: true },
        shorter: 0,
      }
    case 'oval': {
      const k = 0.5523,
        a = long / 2,
        curve = (p: readonly [number, number], q: readonly [number, number], r: readonly [number, number]): string =>
          `C${at(...p)} ${at(...q)} ${at(...r)}`
      return {
        drawn: {
          path: `M${at(a, 0)}${curve([a, half * k], [a * k, half], [0, half])}${curve([-a * k, half], [-a, half * k], [-a, 0])}${curve([-a, -half * k], [-a * k, -half], [0, -half])}${curve([a * k, -half], [a, -half * k], [a, 0])}Z`,
          filled: true,
        },
        shorter: 0,
      }
    }
    case 'triangle':
    case 'none':
      return {
        drawn: { path: `M${at(0, 0)}L${at(long, half)}L${at(long, -half)}Z`, filled: true },
        shorter: long * 0.9,
      }
  }
}
