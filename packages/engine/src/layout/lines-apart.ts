import type { Point } from '../model/connector.ts'
import type { Obstacles } from './obstacles.ts'

/** A line along the grid that turns by itself, with no bends that somebody made. */
export interface Turning {
  readonly points: readonly Point[]
  /** The frames that it may run over. */
  readonly except: ReadonlySet<string>
}
/** The longest part between two corners, which can go a little to the side. Across is along the part. */
interface Part {
  readonly key: string
  /** Which of the points it starts at. */
  readonly at: number
  readonly isLevel: boolean
  readonly low: number
  readonly high: number
  /** Where the line comes to this part and leaves it, and on which side of it. */
  readonly arms: readonly { readonly at: number; readonly side: number }[]
  /** How far it can go to each side. */
  readonly least: number
  readonly most: number
  readonly ends: readonly [string, string]
}
interface Shift<Line> {
  readonly from: Line
  readonly by: number
  readonly line: Line
}

/** The usual room between two lines that would lie on each other. */
const step = 10
/** So much of the parts before and after stays, for a head and a corner. */
const rest = 14
const said = ({ x, y }: Point): string => `${x} ${y}`

function partOf({ points }: Turning): Part | undefined {
  let best = 0,
    long = 0
  for (let i = 1; i < points.length - 2; i++) {
    const [a, b] = [points[i], points[i + 1]] as [Point, Point],
      length = Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
    if (length > long && (a.x === b.x || a.y === b.y)) {
      best = i
      long = length
    }
  }
  const [before, a, b, after] = points.slice(best - 1, best + 3)
  if (best === 0 || before === undefined || a === undefined || b === undefined || after === undefined) return undefined
  const isLevel = a.y === b.y,
    [at, from, to, comes, goes] = isLevel
      ? [a.y, a.x, b.x, before.y - a.y, after.y - b.y]
      : [a.x, a.y, b.y, before.x - a.x, after.x - b.x]
  const room = (side: number) =>
    Math.min(...[comes, goes].map((arm) => (Math.sign(arm) === side ? Math.max(0, Math.abs(arm) - rest) : Infinity)))
  return {
    key: `${isLevel ? 'level' : 'upright'} ${Math.round(at)}`,
    at: best,
    isLevel,
    low: Math.min(from, to),
    high: Math.max(from, to),
    arms: [
      { at: from, side: Math.sign(comes) },
      { at: to, side: Math.sign(goes) },
    ],
    least: -room(-1),
    most: room(1),
    ends: [said(points[0] ?? a), said(points.at(-1) ?? b)],
  }
}
/** The same way with one part of it further to the side. */
const shifted = (points: readonly Point[], { at, isLevel }: Part, by: number): readonly Point[] =>
  points.map((point, i) => {
    if (i !== at && i !== at + 1) return point
    return isLevel ? { x: point.x, y: point.y + by } : { x: point.x + by, y: point.y }
  })

type Bundle = Pick<Part, 'low' | 'high' | 'arms' | 'least' | 'most'> & { readonly ids: readonly string[] }
/** Lines that begin or end at the same place are meant to run together, like the branches of a tree. */
function bundled(parts: readonly (readonly [string, Part])[]): readonly Bundle[] {
  const owner = new Map<string, Set<readonly [string, Part]>>(),
    groups = new Set<Set<readonly [string, Part]>>()
  for (const one of parts) {
    const known = one[1].ends.flatMap((end, i) => owner.get(`${i} ${end}`) ?? []),
      group = new Set([one, ...known.flatMap((other) => [...other])])
    for (const other of known) groups.delete(other)
    groups.add(group)
    for (const [, { ends }] of group) for (const [i, end] of ends.entries()) owner.set(`${i} ${end}`, group)
  }
  return Array.from(groups, (group) => {
    const all = Array.from(group, ([, part]) => part)
    return {
      ids: Array.from(group, ([id]) => id).sort(),
      low: Math.min(...all.map(({ low }) => low)),
      high: Math.max(...all.map(({ high }) => high)),
      arms: all.flatMap(({ arms }) => arms),
      least: Math.max(...all.map(({ least }) => least)),
      most: Math.min(...all.map(({ most }) => most)),
    }
  })
}
/** The bundles that touch each other, directly or through others. */
function touching(bundles: readonly Bundle[]): readonly (readonly Bundle[])[] {
  const groups: Bundle[][] = []
  let end = -Infinity
  for (const bundle of bundles.toSorted((a, b) => a.low - b.low || (nameOf(a) < nameOf(b) ? -1 : 1))) {
    if (bundle.low > end + 4) groups.push([])
    groups.at(-1)?.push(bundle)
    end = Math.max(end, bundle.high)
  }
  return groups.filter((group) => group.length > 1)
}
const nameOf = ({ ids }: Bundle): string => ids[0] ?? ''
/** How often two lines cross if the first one runs on the lower side of the second, by their numbers on the board. */
const crossings = (first: Bundle, second: Bundle): number =>
  second.arms.filter(({ at, side }) => side < 0 && at >= first.low && at <= first.high).length +
  first.arms.filter(({ at, side }) => side > 0 && at >= second.low && at <= second.high).length
/** The order that crosses least, from the lower numbers on. */
function ordered(group: readonly Bundle[]): readonly Bundle[] {
  const costs = new Map(
    group.map((one) => [
      one,
      group.reduce((sum, other) => sum + (other === one ? 0 : crossings(one, other) - crossings(other, one)), 0),
    ]),
  )
  return group.toSorted((a, b) => (costs.get(a) ?? 0) - (costs.get(b) ?? 0) || (nameOf(a) < nameOf(b) ? -1 : 1))
}

/**
 * Moves the parts of lines aside that would lie on a part of another one, so that people can follow each. It keeps what
 * it found, and after a change looks again only at the lines that share a level with a changed one.
 */
export class LinesApart<Line extends object> {
  readonly #turning: (line: Line) => Turning | undefined
  readonly #redraw: (line: Line, points: readonly Point[]) => Line
  readonly #seen = new Map<string, Line>()
  readonly #parts = new Map<string, Part>()
  readonly #levels = new Map<string, Set<string>>()
  readonly #shifts = new Map<string, Shift<Line>>()

  constructor(turning: (line: Line) => Turning | undefined, redraw: (line: Line, points: readonly Point[]) => Line) {
    this.#turning = turning
    this.#redraw = redraw
  }
  /** All lines, of which these were drawn anew. */
  of(
    lines: ReadonlyMap<string, Line>,
    drawn: Iterable<readonly [string, Line]>,
    obstacles: Pick<Obstacles, 'crossed'>,
  ): readonly Line[] {
    const changed = new Set<string>()
    for (const [id, line] of drawn) {
      this.#leave(id, changed)
      this.#seen.set(id, line)
      const turning = this.#turning(line),
        part = turning && partOf(turning)
      if (part === undefined) continue
      this.#parts.set(id, part)
      const level = this.#levels.get(part.key)
      if (level === undefined) this.#levels.set(part.key, new Set([id]))
      else level.add(id)
      changed.add(part.key)
    }
    if (this.#seen.size > lines.size) for (const id of this.#seen.keys()) if (!lines.has(id)) this.#leave(id, changed)
    for (const key of changed) this.#settle(this.#levels.get(key) ?? new Set(), obstacles)
    return this.#shifts.size === 0
      ? [...lines.values()]
      : Array.from(lines, ([id, line]) => this.#shifts.get(id)?.line ?? line)
  }
  #leave(id: string, changed: Set<string>): void {
    const part = this.#parts.get(id)
    this.#seen.delete(id)
    this.#shifts.delete(id)
    this.#parts.delete(id)
    if (part === undefined) return
    const level = this.#levels.get(part.key)
    level?.delete(id)
    if (level?.size === 0) this.#levels.delete(part.key)
    changed.add(part.key)
  }
  #settle(ids: ReadonlySet<string>, obstacles: Pick<Obstacles, 'crossed'>): void {
    const places = new Map<string, number>()
    if (ids.size > 1) {
      const parts = Array.from(ids).flatMap((id) => {
        const part = this.#parts.get(id)
        return part === undefined ? [] : [[id, part] as const]
      })
      for (const group of touching(bundled(parts))) this.#spread(ordered(group), obstacles, places)
    }
    for (const id of ids) {
      const from = this.#seen.get(id),
        part = this.#parts.get(id),
        by = places.get(id) ?? 0,
        before = this.#shifts.get(id)
      if (by === 0 || from === undefined || part === undefined) this.#shifts.delete(id)
      else if (before?.from !== from || before.by !== by) {
        const line = this.#redraw(from, shifted(this.#turning(from)?.points ?? [], part, by))
        this.#shifts.set(id, { from, by, line })
      }
    }
  }
  #spread(group: readonly Bundle[], obstacles: Pick<Obstacles, 'crossed'>, places: Map<string, number>): void {
    const least = Math.max(...group.map((one) => one.least)),
      most = Math.min(...group.map((one) => one.most)),
      between = Math.min(step, (most - least) / (group.length - 1)),
      whole = between * (group.length - 1)
    if (between < 2) return
    const within = (start: number) => Math.min(Math.max(start, least), most - whole)
    // Around where they were, or all to one side of it if something is in the way there.
    for (const start of new Set([-whole / 2, 0, -whole].map(within))) {
      const isClear = group.every(({ ids }, i) => ids.every((id) => this.#isClear(id, start + i * between, obstacles)))
      if (!isClear) continue
      for (const [i, { ids }] of group.entries()) for (const id of ids) places.set(id, start + i * between)
      return
    }
  }
  /** Whether a line runs over no more frames than before. */
  #isClear(id: string, by: number, { crossed }: Pick<Obstacles, 'crossed'>): boolean {
    const part = this.#parts.get(id),
      line = this.#seen.get(id),
      turning = line && this.#turning(line)
    if (part === undefined || turning === undefined) return false
    const over = (points: readonly Point[]) =>
      points
        .slice(part.at - 1, part.at + 3)
        .reduce((sum, to, i, all) => sum + (i === 0 ? 0 : crossed(all[i - 1] ?? to, to, turning.except)), 0)
    return over(shifted(turning.points, part, by)) <= over(turning.points)
  }
}
