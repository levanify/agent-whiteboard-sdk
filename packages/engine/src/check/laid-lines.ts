import type { Route } from '../layout/routes.ts'
import type { Point } from '../model/connector.ts'

/** Lines closer than this look like one. */
const near = 3
/** So far lines may run together without anybody taking one for the other. */
const short = 40

/** A straight part of a line, as it lies on the endless line through it. */
interface Part {
  readonly route: Route
  readonly along: Point
  readonly low: number
  readonly high: number
  readonly beside: number
}
function partsOf(route: Route): readonly Part[] {
  return route.points.flatMap((to, i) => {
    const from = route.points[i - 1]
    if (from === undefined) return []
    const long = Math.hypot(to.x - from.x, to.y - from.y)
    if (long === 0) return []
    const isBack = to.x < from.x - 0.001 || (Math.abs(to.x - from.x) <= 0.001 && to.y < from.y),
      along = { x: ((to.x - from.x) / long) * (isBack ? -1 : 1), y: ((to.y - from.y) / long) * (isBack ? -1 : 1) }
    const ends = [from, to].map(({ x, y }) => x * along.x + y * along.y)
    return [
      { route, along, low: Math.min(...ends), high: Math.max(...ends), beside: from.y * along.x - from.x * along.y },
    ]
  })
}
const place = ({ along, beside }: Part): readonly [number, number] => [
  Math.round(Math.atan2(along.y, along.x) * 100),
  Math.round(beside / near),
]
/** How far two parts run beside each other, close enough to look like one. */
function together(a: Part, b: Part): number {
  const from = Math.max(a.low, b.low),
    long = Math.min(a.high, b.high) - from
  if (long <= 0) return 0
  const apart = (at: number) =>
    Math.hypot(
      at * (a.along.x - b.along.x) - a.beside * a.along.y + b.beside * b.along.y,
      at * (a.along.y - b.along.y) + a.beside * a.along.x - b.beside * b.along.x,
    )
  return Math.max(apart(from), apart(from + long)) <= near ? long : 0
}

const isSame = (a: Point | undefined, b: Point | undefined): boolean =>
  a !== undefined && b !== undefined && Math.hypot(a.x - b.x, a.y - b.y) <= near
const lengthOf = (points: readonly Point[]): number =>
  points.reduce((sum, { x, y }, i) => sum + Math.hypot(x - (points[i - 1]?.x ?? x), y - (points[i - 1]?.y ?? y)), 0)
/** How far two lines from the same point go the same way. */
function shared([from, one, ...ones]: readonly Point[], [, two, ...twos]: readonly Point[]): number {
  if (from === undefined || one === undefined || two === undefined) return 0
  const first = Math.hypot(one.x - from.x, one.y - from.y),
    second = Math.hypot(two.x - from.x, two.y - from.y),
    step = Math.min(first, second)
  const at = ({ x, y }: Point, whole: number) =>
    whole === 0 ? from : { x: from.x + ((x - from.x) * step) / whole, y: from.y + ((y - from.y) * step) / whole }
  const next = at(one, first)
  if (!isSame(next, at(two, second))) return 0
  const rest = (to: Point, whole: number, more: readonly Point[]) =>
    whole - step < 0.001 ? [next, ...more] : [next, to, ...more]
  return step + shared(rest(one, first, ones), rest(two, second, twos))
}
/** The lines from one frame, or to one, may have the same beginning, as those to the children in a tree. */
function branching(a: Route, b: Route): { readonly long: number; readonly isTwice: boolean } {
  const ends = (route: Route) => [
    { points: route.points, head: route.look.fromHead },
    { points: route.points.toReversed(), head: route.look.toHead },
  ]
  const fans = ends(a).flatMap((one) =>
    ends(b).flatMap((two) =>
      isSame(one.points[0], two.points[0])
        ? [{ isAlike: (one.head === 'none') === (two.head === 'none'), long: shared(one.points, two.points) }]
        : [],
    ),
  )
  return {
    long: fans.reduce((sum, { isAlike, long }) => sum + (isAlike ? long : 0), 0),
    isTwice: fans.some(({ long }) => long > 0 && long >= Math.max(lengthOf(a.points), lengthOf(b.points)) - near),
  }
}

const endsOf = ({ points, look }: Route) =>
  [
    { point: points[0], head: look.fromHead },
    { point: points.at(-1), head: look.toHead },
  ].map(({ point, head }) => ({
    at: `${Math.round(point?.x ?? 0)} ${Math.round(point?.y ?? 0)}`,
    isHead: head !== 'none',
  }))

/** The lines of a board that were looked at, to find the ones that lie on another one. */
export class LaidLines {
  readonly #parts = new Map<string, Part[]>()
  readonly #ends = new Set<string>()

  add(route: Route): void {
    for (const { at, isHead } of endsOf(route)) this.#ends.add(`${at} ${isHead}`)
    for (const part of partsOf(route)) {
      const key = place(part).join()
      const known = this.#parts.get(key)
      if (known === undefined) this.#parts.set(key, [part])
      else known.push(part)
    }
  }
  /** How many ends of this line have a head where others have none, or the other way round. */
  mixed(route: Route): number {
    return endsOf(route).filter(({ at, isHead }) => this.#ends.has(`${at} ${!isHead}`)).length
  }
  /** The first line that this one cannot be told apart from. */
  under(route: Route): Route | undefined {
    const runs = new Map<Route, number>()
    for (const part of partsOf(route)) {
      const [angle, beside] = place(part)
      for (const turn of [-1, 0, 1])
        for (const step of [-1, 0, 1])
          for (const other of this.#parts.get(`${angle + turn},${beside + step}`) ?? []) {
            const long = together(part, other)
            if (long > 0) runs.set(other.route, (runs.get(other.route) ?? 0) + long)
          }
    }
    for (const [other, long] of runs) {
      if (long <= short && long < lengthOf(route.points) - near) continue
      const { long: usual, isTwice } = branching(route, other)
      if (isTwice || long - usual > short) return other
    }
    return undefined
  }
}
