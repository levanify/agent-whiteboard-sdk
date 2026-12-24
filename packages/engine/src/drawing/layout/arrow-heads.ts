import { cosine, degreesTo, sine } from './turning.ts'

export const headKinds = [
  'none',
  'triangle',
  'stealth',
  'diamond',
  'oval',
  'arrow',
  'bar',
  'bars',
  'cross',
  'one',
  'many',
  'zeroOrOne',
  'oneOrMany',
  'zeroOrMany',
] as const
export type HeadKind = (typeof headKinds)[number]
export type HeadSize = 'sm' | 'med' | 'lg'
export interface Head {
  readonly kind: HeadKind
  readonly width: HeadSize
  readonly length: HeadSize
  /** Only its outline, with the line ending where it begins. */
  readonly open?: boolean
}
export interface DrawnHead {
  readonly path: string
  readonly look: 'filled' | 'open' | 'line'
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
  { kind, width, length, open = false }: Head,
  tip: Point,
  from: Point,
  lineWidth: number,
): { readonly drawn: DrawnHead; readonly shorter: number } {
  const size = Math.max(lineWidth, 2),
    long = size * times[length],
    half = (size * times[width]) / 2,
    angle = degreesTo(tip.x - from.x, tip.y - from.y),
    c = cosine(angle),
    s = sine(angle),
    look = open ? 'open' : 'filled'
  const at = (back: number, aside: number): string =>
    `${round(tip.x - back * c - aside * s)} ${round(tip.y - back * s + aside * c)}`
  const bar = (back: number): string => `M${at(back, half)}L${at(back, -half)}`,
    // Lines of two points each, which have no inside to fill.
    foot = `M${at(0, half)}L${at(long, 0)}M${at(long, 0)}L${at(0, -half)}`,
    ring = (back: number, r: number): string => {
      const k = r * 0.5523,
        [near, far] = [back - r, back + r]
      return `M${at(far, 0)}C${at(far, k)} ${at(back + k, r)} ${at(back, r)}C${at(back - k, r)} ${at(near, k)} ${at(near, 0)}C${at(near, -k)} ${at(back - k, -r)} ${at(back, -r)}C${at(back + k, -r)} ${at(far, -k)} ${at(far, 0)}Z`
    }
  // The line goes on to the frame through all of these. They have that part of it too, for lines with dashes.
  const through = (path: string, to: number, look: DrawnHead['look'] = 'line') => ({
    drawn: { path: `M${at(0, 0)}L${at(to, 0)}${path}`, look },
    shorter: 0,
  })
  switch (kind) {
    case 'bars':
      return through(bar(long * 0.4) + bar(long * 0.8), long * 0.8)
    case 'cross':
      return {
        drawn: { path: `M${at(0, half)}L${at(long, -half)}M${at(0, -half)}L${at(long, half)}`, look: 'line' },
        shorter: long / 2,
      }
    case 'one':
      return through(bar(long * 0.6), long * 0.6)
    case 'many':
      return through(foot, long)
    case 'oneOrMany':
      return through(foot + bar(long * 1.35), long * 1.35)
    case 'zeroOrOne':
      return through(bar(long * 0.5) + ring(long * 1.2, long * 0.35), long * 0.85, 'open')
    case 'zeroOrMany':
      return through(foot + ring(long * 1.35, long * 0.35), long, 'open')
    case 'arrow':
      return {
        drawn: { path: `M${at(long, half)}L${at(0, 0)}L${at(long, -half)}`, look: 'line' },
        shorter: lineWidth / 2,
      }
    case 'bar':
      return {
        drawn: { path: `M${at(lineWidth / 2, half)}L${at(lineWidth / 2, -half)}`, look: 'line' },
        shorter: lineWidth / 2,
      }
    case 'stealth':
      return {
        drawn: { path: `M${at(0, 0)}L${at(long, half)}L${at(long * 0.6, 0)}L${at(long, -half)}Z`, look },
        shorter: long * 0.55,
      }
    case 'diamond':
      return {
        drawn: { path: `M${at(0, 0)}L${at(long / 2, half)}L${at(long, 0)}L${at(long / 2, -half)}Z`, look },
        shorter: long,
      }
    case 'oval': {
      const k = 0.5523,
        a = long / 2,
        curve = (p: readonly [number, number], q: readonly [number, number], r: readonly [number, number]): string =>
          `C${at(a + p[0], p[1])} ${at(a + q[0], q[1])} ${at(a + r[0], r[1])}`
      return {
        drawn: {
          path: `M${at(long, 0)}${curve([a, half * k], [a * k, half], [0, half])}${curve([-a * k, half], [-a, half * k], [-a, 0])}${curve([-a, -half * k], [-a * k, -half], [0, -half])}${curve([a * k, -half], [a, -half * k], [a, 0])}Z`,
          look,
        },
        shorter: long,
      }
    }
    case 'triangle':
    case 'none':
      return {
        drawn: { path: `M${at(0, 0)}L${at(long, half)}L${at(long, -half)}Z`, look },
        shorter: open ? long : long * 0.9,
      }
  }
}
