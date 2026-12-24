import { type Head, type LineWithHeads, withHeads } from '../drawing/layout/arrow-heads.ts'
import { isRefusal, type Refusal, refuse } from '../kernel/define/refusal.ts'
import {
  type Box,
  bendsFrom,
  boxAt,
  type Connector,
  type End,
  edgeId,
  framesOf,
  type Point,
  patched,
} from '../model/connector.ts'
import { type BoardReader, type FrameId, scene } from '../model/frame.ts'
import type { Region } from '../model/viewport.ts'
import { type Seen, wallOf } from './lane-walls.ts'
import { curvesThrough, nearestOn, pointAlong, pointsOf, squared } from './line.ts'
import { standingApart } from './line-labels.ts'
import { LinesApart } from './lines-apart.ts'
import { type Obstacles, obstaclesIn, type Placed } from './obstacles.ts'
import { lettersOn } from './palette.ts'
import { Ends, facing, type Side, type Touch, type Touches } from './spread-ends.ts'
import { boxAsTurned } from './turned-box.ts'

interface Look {
  readonly colour: string
  readonly width: number
  readonly dash: NonNullable<Connector['dash']>
  readonly line: NonNullable<Connector['line']>
  readonly fromHead: NonNullable<Connector['fromHead']>
  readonly toHead: NonNullable<Connector['toHead']>
  readonly labelSize: number
  readonly labelColour: string
  /** Behind the labels. Nothing for the colour of the board, close around the letters. */
  readonly labelFill: Connector['labelFill']
  readonly opacity: number
  readonly flow: Connector['flow']
}
export interface Route {
  readonly id: string
  readonly semantic: Connector['semantic']
  readonly look: Look
  readonly points: readonly Point[]
  /** The points between two stops, which are the ends and the bends. */
  readonly legs: readonly (readonly Point[])[]
  readonly bends: readonly Point[]
  readonly origin: Point
  readonly arrow: LineWithHeads
  readonly label: Point & { readonly text: string }
  /** The labels after the first one, in their order along the line. */
  readonly more: readonly (Point & { readonly which: string; readonly text: string })[]
}

const ink = '#192738'
/** How a connector looks, with the usual for what it does not say. */
export function lookOf(edge: Omit<Connector, 'id' | 'from' | 'to' | 'label'>): Look {
  return {
    colour: edge.colour ?? ink,
    width: edge.width ?? 2,
    dash: edge.dash ?? 'solid',
    line: edge.line ?? 'elbow',
    fromHead: edge.fromHead ?? 'none',
    toHead: edge.toHead ?? (edge.semantic?.kind === 'inheritance' ? 'triangleOpen' : 'triangle'),
    labelSize: edge.labelSize ?? 13,
    labelColour:
      edge.labelColour ??
      (edge.labelFill === undefined || edge.labelFill === 'none' ? ink : lettersOn(edge.labelFill, ink)),
    labelFill: edge.labelFill,
    opacity: edge.opacity ?? 1,
    flow: edge.flow,
  }
}
const shapes: Readonly<Record<Look['toHead'], Pick<Head, 'kind' | 'open'>>> = {
  none: { kind: 'none' },
  arrow: { kind: 'arrow' },
  triangle: { kind: 'triangle' },
  triangleOpen: { kind: 'triangle', open: true },
  circle: { kind: 'oval' },
  circleOpen: { kind: 'oval', open: true },
  diamond: { kind: 'diamond' },
  diamondOpen: { kind: 'diamond', open: true },
  bar: { kind: 'bar' },
  bars: { kind: 'bars' },
  cross: { kind: 'cross' },
  one: { kind: 'one' },
  many: { kind: 'many' },
  zeroOrOne: { kind: 'zeroOrOne' },
  oneOrMany: { kind: 'oneOrMany' },
  zeroOrMany: { kind: 'zeroOrMany' },
}
const headOf = (head: Look['toHead']): Head => ({ ...shapes[head], width: 'lg', length: 'lg' })
/** A crow's foot with a second sign behind it is longer than other heads, and all of it is before the first corner. */
const roomFor = (head: Look['toHead'], width: number): number =>
  ['zeroOrOne', 'oneOrMany', 'zeroOrMany'].includes(head) ? Math.max(width, 2) * 9 : Math.max(8, width * 5 - 2)

const outward: Readonly<Record<Side, Point>> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
}
/** The way from a point to another one along the grid, the longer way first. */
function towards(from: Point, to: Point): Point {
  const x = to.x - from.x,
    y = to.y - from.y
  return Math.abs(x) >= Math.abs(y) ? { x: Math.sign(x), y: 0 } : { x: 0, y: Math.sign(y) }
}
interface Attached {
  /** On the side of the frame. */
  readonly at: Point
  /** On its outline, which is further in for a shape that does not fill its box. */
  readonly tip: Point
  /** Where the line goes from its end. For an end on the board this is only a preference. */
  readonly away: Point
  /** The first point after the end, a little way out of the frame. */
  readonly out: Point
}
function attach(
  { semantic }: Connector,
  end: End,
  box: Box,
  next: Box,
  gap: number,
  touch: Touch | undefined,
): Attached {
  if (!('id' in end)) {
    const at = { x: box.x, y: box.y }
    return { at, tip: at, away: towards(at, middleOf(next)), out: at }
  }
  const isMessage = semantic?.kind === 'message',
    side = end.side === 'auto' ? facing(box, next, isMessage) : end.side,
    away = isMessage ? outward[side === 'right' ? 'right' : 'left'] : outward[side],
    { x, y } = middleOf(box),
    { along, deep } = touch ?? { along: 0, deep: 0 }
  const at = isMessage
    ? { x, y: box.y + 60 + 36 * semantic.order }
    : {
        x: x + (away.x * box.width) / 2 + (away.x === 0 ? along : 0),
        y: y + (away.y * box.height) / 2 + (away.y === 0 ? along : 0),
      }
  // A turned frame can reach out of its side.
  const far = Math.max(gap, gap - deep),
    tip = deep === 0 ? at : { x: at.x - away.x * deep, y: at.y - away.y * deep }
  return { at, tip, away, out: { x: at.x + away.x * far, y: at.y + away.y * far } }
}
const middleOf = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })

/** The frames that a line goes round. */
interface Surroundings extends Pick<Obstacles, 'crossed'> {
  /** The edges of the space that they take up together. */
  readonly outside: Region
  readonly except: ReadonlySet<string>
}
const nowhere: Region = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
const nothing: Surroundings = { crossed: () => 0, outside: nowhere, except: new Set() }

/** More than any way round could cost. */
const overObstacle = 1e9
/** How far from everything the way round it goes. */
const lane = 8
/** Where a line turns between its ends, the best place first. Halfway leaves room for the head at both of them. */
const turns = [0.5, 0.25, 0.75]
/** Whether a way along the grid goes on in the same direction at its second point. */
const goesOn = (a: Point, b: Point, c: Point): boolean =>
  (a.x === b.x && b.x === c.x && Math.sign(b.y - a.y) === Math.sign(c.y - b.y)) ||
  (a.y === b.y && b.y === c.y && Math.sign(b.x - a.x) === Math.sign(c.x - b.x))
/** The shortest way along the grid that goes round the frames. */
function wayRound(
  { at: start, out: a }: Attached,
  { at: finish, out: b }: Attached,
  { crossed, outside, except }: Surroundings,
): { readonly points: readonly Point[]; readonly minds: Region } {
  const top = Math.min(a.y, b.y, outside.top),
    bottom = Math.max(a.y, b.y, outside.bottom),
    left = Math.min(a.x, b.x, outside.left),
    right = Math.max(a.x, b.x, outside.right)
  const between = (from: number, to: number) => turns.map((share) => from + (to - from) * share)
  // Of ways that are as good, the first one is taken.
  const paths = [
    ...[...between(a.y, b.y), top - lane, bottom + lane].map((y) => [
      { x: a.x, y },
      { x: b.x, y },
    ]),
    ...[...between(a.x, b.x), left - lane, right + lane].map((x) => [
      { x, y: a.y },
      { x, y: b.y },
    ]),
    [{ x: a.x, y: b.y }],
    [{ x: b.x, y: a.y }],
  ]
  let best: readonly Point[] = [start, finish],
    score = Infinity
  const ways = paths.map((path) => {
    const points = [start]
    let cost = 0
    for (const point of [a, ...path, b, finish]) {
      const last = points.at(-1) ?? start
      if (last.x === point.x && last.y === point.y) continue
      const before = points.at(-2)
      if (before !== undefined && goesOn(before, last, point)) points.pop()
      points.push(point)
    }
    // The shortest way, and of ways as short the one with the fewest corners.
    for (let i = 1; i < points.length; i++) {
      const prior = points[i - 1] ?? start,
        point = points[i] ?? start
      cost += Math.abs(prior.x - point.x) + Math.abs(prior.y - point.y) + 1
    }
    return { points, cost }
  })
  // The shortest first, so that the longer ones need no look at what is in their way.
  for (const way of ways.sort((one, other) => one.cost - other.cost)) {
    const { points } = way
    let { cost } = way
    if (cost >= score) break
    // An arrow goes round what is in its way. With no way round it goes straight over it, but it always shows.
    for (let i = 1; i < points.length && cost < score; i++)
      cost += overObstacle * crossed(points[i - 1] ?? start, points[i] ?? start, except)
    if (cost < score) {
      best = points
      score = cost
    }
  }
  // No way that is as short leaves these bounds, so what is outside them has no say.
  const spare =
    score < overObstacle ? (score - Math.abs(start.x - finish.x) - Math.abs(start.y - finish.y)) / 2 : Infinity
  const minds = {
    left: Math.min(start.x, finish.x) - spare,
    right: Math.max(start.x, finish.x) + spare,
    top: Math.min(start.y, finish.y) - spare,
    bottom: Math.max(start.y, finish.y) + spare,
  }
  return { points: best, minds }
}

interface Routed {
  readonly path: Route
  /** A frame that stays out of these bounds changes nothing about the line. */
  readonly minds: Region
}
function route(edge: Connector, source: Box, target: Box, touches: Touches, surroundings: Surroundings): Routed {
  const look = lookOf(edge),
    base = bendsFrom(source, target),
    bends = (edge.via ?? []).map(({ x, y }) => ({ x: x + base.x, y: y + base.y })),
    spot = (point: Point | undefined): Box | undefined => point && { ...point, width: 0, height: 0 }
  // A thick line has a long head, which needs room before the first corner.
  const start = attach(
      edge,
      edge.from,
      source,
      spot(bends[0]) ?? target,
      roomFor(look.fromHead, look.width),
      touches.from,
    ),
    end = attach(edge, edge.to, target, spot(bends.at(-1)) ?? source, roomFor(look.toHead, look.width), touches.to),
    origin = start.tip,
    stops = [start.tip, ...bends, end.tip]
  let legs: readonly (readonly Point[])[],
    middle: Point | undefined,
    path: string | undefined,
    minds = nowhere
  const said = ({ x, y }: Point) => `${x - origin.x} ${y - origin.y}`
  if (look.line === 'curved') {
    const curves = curvesThrough(stops, start.away, { x: -end.away.x, y: -end.away.y })
    legs = curves.map(pointsOf)
    path = `M0 0${curves.map(([, b, c, d]) => `C${said(b)} ${said(c)} ${said(d)}`).join('')}`
  } else if (look.line === 'straight') legs = stops.slice(1).map((to, i) => [stops[i] ?? to, to])
  else if (bends.length === 0) {
    const way = wayRound(start, end, edge.semantic?.kind === 'message' ? nothing : surroundings)
    // The ways are compared from side to side. Inside its own box a line only goes on to the outline.
    legs = [[start.tip, ...way.points.slice(1, -1), end.tip]]
    middle = middleAlong(way.points, edge)
    if (edge.semantic?.kind !== 'message') minds = way.minds
  } else {
    const ways = squared([start.tip, start.out, ...bends, end.out, end.tip])
    legs = [ways.slice(0, 2).flat(), ...ways.slice(2, -2), ways.slice(-2).flat()]
  }
  return { path: drawnAlong(edge, look, legs, bends, { path, middle }), minds }
}
/** A line on its way over the board, with its heads and labels. */
function drawnAlong(
  edge: Connector,
  look: Look,
  legs: Route['legs'],
  bends: readonly Point[],
  { path, middle }: { readonly path?: string | undefined; readonly middle?: Point | undefined },
): Route {
  const points = legs.flat().filter((point, i, all) => point.x !== all[i - 1]?.x || point.y !== all[i - 1]?.y),
    origin = points[0] ?? { x: 0, y: 0 }
  let arrow: LineWithHeads | undefined
  const at = edge.labelAt === undefined ? (middle ?? pointAlong(points, 0.5)) : pointAlong(points, edge.labelAt)
  const first = { ...at, text: edge.label, which: undefined },
    more = (edge.moreLabels ?? [])
      .toSorted((a, b) => a.at - b.at)
      .map(({ id, text, at }) => ({ ...pointAlong(points, at), which: id, text })),
    // Only what says something takes room.
    speaking = more.length === 0 ? [] : [first, ...more].filter(({ text }) => text.trim() !== ''),
    apart = new Map(standingApart(speaking, look).map(({ which, y }) => [which, y]))
  return {
    id: edge.id,
    semantic: edge.semantic,
    look,
    origin,
    points,
    legs,
    bends,
    // Most lines of a large board are out of sight, and those are never drawn.
    get arrow() {
      const way = () => points.map(({ x, y }, i) => `${i === 0 ? 'M' : 'L'}${x - origin.x} ${y - origin.y}`).join('')
      arrow ??= withHeads(path ?? way(), look.width, headOf(look.fromHead), headOf(look.toHead))
      return arrow
    },
    label: { x: at.x, y: apart.get(undefined) ?? at.y, text: edge.label },
    more: more.map((label) => ({ ...label, y: apart.get(label.which) ?? label.y })),
  }
}
/** How much of a line the counts at its ends need. */
const countRoom = 40
/** The middle of the longest part, where the label has most room. Counts at the ends need some of the first and the last. */
function middleAlong(points: readonly Point[], { semantic }: Pick<Connector, 'semantic'>): Point | undefined {
  const taken = semantic?.kind === 'er' && points.length > 3 ? countRoom : 0
  let long = -Infinity,
    middle: Point | undefined
  for (const [i, to] of points.entries()) {
    const from = points[i - 1] ?? to,
      isEnd = i < 2 || i === points.length - 1,
      length = Math.abs(from.x - to.x) + Math.abs(from.y - to.y) - (isEnd ? taken : 0)
    if (length > long) {
      long = length
      middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }
    }
  }
  return middle
}

export { facing, pointAlong }
/** The place on a drawn connector that is nearest to a point: which leg it is on, and the share of the whole line. */
export function placeOn({ points, legs }: Route, to: Point) {
  const distances = legs.map((leg) => nearestOn(leg, to).distance)
  return { leg: distances.indexOf(Math.min(...distances)), ...nearestOn(points, to) }
}
/** What a drawn connector covers. */
export function reachOf({ points, look }: Route): Box {
  const across = points.map((point) => point.x),
    down = points.map((point) => point.y),
    more = look.width * 2.5,
    x = Math.min(...across) - more,
    y = Math.min(...down) - more
  return { x, y, width: Math.max(...across) + more - x, height: Math.max(...down) + more - y }
}

export const counts = Object.freeze({ one: '1', zeroOrOne: '0..1', oneOrMany: '1..*', zeroOrMany: '0..*' })
export function semanticLabels({ points, origin, label, look, semantic }: Route) {
  if (semantic === undefined) return []
  if (semantic.kind !== 'er')
    return [
      {
        x: label.x - origin.x,
        y: label.y - origin.y + (label.text === '' ? 15 : 10 + look.labelSize * 0.7 * label.text.split('\n').length),
        text: semantic.kind === 'message' ? String(semantic.order + 1) : semantic.kind,
      },
    ]
  const end = points.at(-1) ?? origin
  const mark = (at: Point, near: Point | undefined, text: string) => ({
    x: at.x - origin.x + Math.sign((near ?? at).x - at.x) * 18,
    y: at.y - origin.y + ((near ?? at).y < at.y ? -10 : 16),
    text,
  })
  return [mark(origin, points.at(1), counts[semantic.from]), mark(end, points.at(-2), counts[semantic.to])]
}

export function connectorAt(state: BoardReader, id: string) {
  const parsed = edgeId.safeParse(id)
  return parsed.success ? state.edges.get(parsed.data) : undefined
}

/** The line as it is drawn, but without the frames it was attached to: its ends stay where they touched them. */
export function loosened(edge: Connector, { points, bends }: Pick<Route, 'points' | 'bends'>): Connector | undefined {
  const from = points[0],
    to = points.at(-1)
  if (from === undefined || to === undefined) return undefined
  const at = bendsFrom({ ...from, width: 0, height: 0 }, { ...to, width: 0, height: 0 }),
    via = bends.length === 0 ? null : bends.map(({ x, y }) => ({ x: x - at.x, y: y - at.y }))
  const loose = patched(edge, { from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y }, via })
  return isRefusal(loose) ? undefined : loose
}
export interface Drawn {
  readonly edge: Connector
  readonly path: Route | Refusal
}
interface Known extends Drawn {
  readonly touches: Touches
  readonly minds: Region
  readonly outside: Region
  readonly containers: readonly FrameId[]
  /** The frames that are not in its way. */
  readonly except: ReadonlySet<string>
}
/** The lines that turn by themselves can give way to each other. */
const turningOf = ({ edge, path, except }: Known) =>
  isRefusal(path) || path.look.line !== 'elbow' || path.bends.length > 0 || edge.semantic?.kind === 'message'
    ? undefined
    : { points: path.points, except }
const onWay = (line: Known, points: readonly Point[]): Known =>
  isRefusal(line.path)
    ? line
    : { ...line, path: drawnAlong(line.edge, line.path.look, [points], [], { middle: middleAlong(points, line.edge) }) }
const isSameTouch = (a: Touch | undefined, b: Touch | undefined): boolean =>
  a?.along === b?.along && a?.deep === b?.deep
const isSameOutline = (a: Placed['style'], b: Placed['style']): boolean =>
  a === b ||
  (a?.preset === b?.preset &&
    a?.degrees === b?.degrees &&
    a?.outline === b?.outline &&
    a?.flipX === b?.flipX &&
    a?.flipY === b?.flipY)
/** With more frames moved than this, they are sorted anew. */
const mostMoved = 300
/**
 * Draws the connectors of one board again and again. It keeps every line that a change cannot have altered, so moving a
 * frame costs as much as the lines near it and not as much as the whole board.
 */
export class Router {
  #lines = new Map<string, Known>()
  #frames: ReadonlyMap<FrameId, Seen> = new Map()
  #given: readonly Seen[] | undefined
  readonly #ends = new Ends()
  readonly #apart = new LinesApart(turningOf, onWay)
  #base = obstaclesIn([])
  /** The walls that are not where the base has them. */
  #moved = new Map<FrameId, Placed | undefined>()

  /** The lines that share the sides of the frames, `among` which these are, say where each of these ends. */
  route(edges: Iterable<Connector>, frames: readonly Seen[], among?: Iterable<Connector>): readonly Drawn[] {
    const altered = this.#take(frames),
      asked = [...edges],
      touchesOf = this.#ends.of(among === undefined ? asked : [...among], this.#frames, altered),
      around = boundsOf([...altered.values()].flat()),
      obstacles = this.#base.with(this.#moved)
    const lines = new Map<string, Known>(),
      drawn: [string, Known][] = []
    for (const edge of asked) {
      const known = this.#lines.get(edge.id),
        touches = touchesOf(edge)
      const isKept =
        known?.edge === edge &&
        isSameTouch(known.touches.from, touches.from) &&
        isSameTouch(known.touches.to, touches.to) &&
        !framesOf(edge).some((id) => altered.has(id)) &&
        (altered.size === 0 || !this.#isTouched(known, altered, around, obstacles))
      const line = isKept
        ? known
        : this.#draw(edge, touches, obstacles, known?.edge === edge ? known.containers : undefined)
      lines.set(edge.id, line)
      if (!isKept) drawn.push([edge.id, line])
    }
    this.#lines = lines
    return this.#apart.of(lines, drawn, obstacles)
  }
  /** Gives every frame that came, went or moved, with where it was and is. */
  #take(frames: readonly Seen[]): ReadonlyMap<FrameId, readonly Placed[]> {
    if (frames === this.#given) return new Map()
    this.#given = frames
    const before = this.#frames,
      now = new Map(frames.map((frame) => [frame.id, boxAsTurned(frame)])),
      altered = new Map<FrameId, readonly Placed[]>()
    let isNested = false
    for (const [id, frame] of now) {
      const old = before.get(id)
      if (old === undefined) altered.set(id, [frame])
      else if (
        old.x !== frame.x ||
        old.y !== frame.y ||
        old.width !== frame.width ||
        old.height !== frame.height ||
        old.lane !== frame.lane ||
        !isSameOutline(old.style, frame.style)
      )
        altered.set(id, [old, frame])
      isNested ||= old !== undefined && old.parent !== frame.parent
    }
    for (const [id, old] of before) if (!now.has(id)) altered.set(id, [old])
    this.#frames = now
    for (const id of altered.keys()) {
      const old = before.get(id),
        frame = now.get(id),
        wall = frame && wallOf(frame)
      if (old !== undefined) this.#moved.set(wallOf(old).id, undefined)
      if (wall !== undefined) this.#moved.set(wall.id, wall)
    }
    if (isNested) this.#lines.clear()
    if (before.size === 0 || this.#moved.size > mostMoved) {
      this.#base = obstaclesIn([...now.values()].map(wallOf))
      this.#moved = new Map()
    }
    return altered
  }
  #isTouched(line: Known, altered: ReadonlyMap<FrameId, readonly Placed[]>, around: Region, obstacles: Obstacles) {
    const { minds, outside } = line
    if (minds.left > minds.right) return false
    if (meets(minds, around))
      for (const boxes of altered.values()) if (boxes.some((box) => meets(minds, boundsOf([box])))) return true
    // The way round everything moves with the outermost frame, however far away that is.
    const next = obstacles.around(new Set(line.containers))
    const isNear = (side: 'left' | 'top', other: 'right' | 'bottom') =>
      (next[side] !== outside[side] && Math.max(next[side], outside[side]) - lane >= minds[side]) ||
      (next[other] !== outside[other] && Math.min(next[other], outside[other]) + lane <= minds[other])
    return isNear('left', 'right') || isNear('top', 'bottom')
  }
  #draw(edge: Connector, touches: Touches, obstacles: Obstacles, known: readonly FrameId[] | undefined): Known {
    const boxOf = (id: string) => this.#frames.get(id as FrameId),
      source = boxAt(edge.from, boxOf),
      target = boxAt(edge.to, boxOf),
      containers = known ?? this.#containersOf(edge)
    if (source === undefined || target === undefined)
      return {
        edge,
        touches,
        path: refuse('deleted', 'Choose existing endpoints'),
        minds: nowhere,
        outside: nowhere,
        containers,
        except: new Set(),
      }
    // A line that ends at a lane goes round all of it.
    const lanes = framesOf(edge)
        .flatMap((id) => this.#frames.get(id) ?? [])
        .filter((frame) => frame.lane !== undefined),
      walls =
        lanes.length === 0
          ? obstacles
          : this.#base.with(new Map([...this.#moved, ...lanes.map((lane) => [lane.id, lane] as const)]))
    // An end on the board can be inside a frame, which is then no obstacle either.
    const under = [edge.from, edge.to].flatMap((end) => ('id' in end ? [] : walls.at(end))),
      except = new Set([...containers, ...under]),
      outside = walls.around(except)
    return {
      edge,
      touches,
      ...route(edge, source, target, touches, { crossed: walls.crossed, outside, except }),
      outside,
      containers,
      except,
    }
  }
  #containersOf(edge: Connector): readonly FrameId[] {
    const containers = new Set<FrameId>()
    for (const id of framesOf(edge)) {
      let parent = this.#frames.get(id)?.parent ?? null
      while (parent !== null && !containers.has(parent)) {
        containers.add(parent)
        parent = this.#frames.get(parent)?.parent ?? null
      }
    }
    return [...containers]
  }
}
const boundsOf = (boxes: readonly Box[]): Region => {
  let { left, top, right, bottom } = nowhere
  for (const box of boxes) {
    left = Math.min(left, box.x)
    top = Math.min(top, box.y)
    right = Math.max(right, box.x + box.width)
    bottom = Math.max(bottom, box.y + box.height)
  }
  return { left, top, right, bottom }
}
const meets = (a: Region, b: Region): boolean =>
  a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top

/**
 * Some lines, or all. Of some, the ends stand where they do `among` all of them. Only a stretch that gives way to another
 * line is where it would be without that one.
 */
export const routeEach = (
  edges: Iterable<Connector>,
  frames: readonly Seen[],
  among?: Iterable<Connector>,
): readonly Drawn[] => new Router().route(edges, frames, among)

/** Every connector of the board with its way. */
export function routes(state: BoardReader | undefined): readonly Route[] | Refusal {
  if (state === undefined) return refuse('deleted', 'Open the board before routing')
  const result: Route[] = []
  for (const { path } of routeEach(state.edges.values(), scene(state))) {
    if ('refused' in path) return path
    result.push(path)
  }
  return result
}
