import { listOf, record } from '../kernel/define/ids.ts'
import { mustBe } from '../kernel/define/must-be.ts'
import { ifReads } from '../kernel/define/read-as.ts'
import { isRefusal, type Refusal, refuse } from '../kernel/define/refusal.ts'
import { boxAt, type Connector, type End, frameOf, framesOf } from '../model/connector.ts'
import { ancestry, type BoardReader, extent, type Frame, type FrameId, origin } from '../model/frame.ts'
import { kanbanOf, laid } from '../model/kanban.ts'
import { type Relocations, relocations } from '../model/relocation.ts'
import { differing, update } from '../model/rework.ts'
import { objectId } from '../model/spatial-index.ts'
import type { Region } from '../model/viewport.ts'
import { connectorWays } from './connector-ways.ts'
import { around, holds, meet, moved, wayClear } from './free-place.ts'
import { circle, columns, forward, grid, type Link, layered, ranksOf, type Spots, type Step, tree } from './layered.ts'
import { branchBox, mapNodes } from './mind-map.ts'
import { type Placed, PlacedBoard, roomOf } from './placed-board.ts'
import { facing } from './routes.ts'
import { groupOf, inGroups, type Name, type People, type Sorting } from './sorted-groups.ts'

export interface LayoutInput {
  readonly ids: readonly string[]
  readonly layout: 'flow' | 'tree' | 'grid' | 'circle' | 'groups'
  /** What makes a group when they are sorted. */
  readonly by?: Sorting | undefined
  readonly direction?: Direction | undefined
  readonly columns?: number | undefined
  readonly gap?: number | undefined
  /** Frames that stay where they are, as locked ones do. */
  readonly hold?: readonly string[] | undefined
  /** Where the top left corner of the whole goes, and how large it may be. */
  readonly into?:
    | {
        readonly x: number
        readonly y: number
        readonly width?: number | undefined
        readonly height?: number | undefined
      }
    | undefined
}
/** One chosen frame: the room it takes, and the frame it lies on, if any. */
interface Item {
  readonly frame: Placed
  readonly box: Region
  readonly home: Placed | undefined
}
type Axis = 'right' | 'down'
export type Direction = Axis | 'left' | 'up'
const axisOf = (direction: Direction): Axis => (direction === 'left' || direction === 'right' ? 'right' : 'down')
const isBack = (direction: Direction | undefined): boolean => direction === 'left' || direction === 'up'
type Targets = Map<FrameId, { readonly x: number; readonly y: number }>

const edge = 20

function boxOf(frame: Placed): Region {
  return around([frame.paint, ...(frame.branches === undefined ? [] : mapNodes(frame)).map(branchBox)])
}
function stepOf({ frame, box }: Item, direction: Direction): Step {
  const { left, top } = box,
    width = box.right - left,
    height = box.bottom - top
  return axisOf(direction) === 'right'
    ? { id: frame.id, long: width, wide: height, along: isBack(direction) ? -box.right : left, across: top }
    : { id: frame.id, long: height, wide: width, along: isBack(direction) ? -box.bottom : top, across: left }
}
/** About as wide as the label of a connector is drawn. */
const labelRoom = (text: string, direction: Direction): number =>
  text === '' ? 0 : axisOf(direction) === 'right' ? Math.min(280, text.length * 8 + 48) : 60

function inParts(steps: readonly Step[], links: readonly Link[]): Step[][] {
  const group = new Map(steps.map(({ id }) => [id, id]))
  const rootOf = (id: string): string => {
    let at = id
    for (let up = group.get(at) ?? at; up !== at; up = group.get(at) ?? at) {
      group.set(at, group.get(up) ?? up)
      at = up
    }
    return at
  }
  for (const { from, to } of links) group.set(rootOf(from), rootOf(to))
  const parts = new Map<string, Step[]>()
  for (const step of steps) {
    const root = rootOf(step.id)
    parts.set(root, [...(parts.get(root) ?? []), step])
  }
  return [...parts.values()]
}
/** Each connected part by itself, one after the other, and the frames without connectors in a grid at the end. */
function placeAll(steps: readonly Step[], links: readonly Link[], layout: 'flow' | 'tree', gap: number): Spots {
  const parts = inParts(steps, links),
    loose = parts.filter((part) => part.length === 1).flat(),
    all: Spots = new Map()
  let below = 0
  const put = (spots: Spots) => {
    const top = Math.min(...[...spots.values()].map((spot) => spot.across)),
      start = Math.min(...[...spots.values()].map((spot) => spot.along))
    let bottom = 0
    for (const [id, spot] of spots) {
      const across = below + spot.across - top
      all.set(id, { along: spot.along - start, across })
      bottom = Math.max(bottom, across + (wide.get(id) ?? 0))
    }
    below = bottom + gap * 2
  }
  const wide = new Map(steps.map((step) => [step.id, step.wide]))
  const first = (part: readonly Step[]) => Math.min(...part.map((step) => step.across))
  for (const part of parts.filter((part) => part.length > 1).sort((a, b) => first(a) - first(b))) {
    const ids = new Set(part.map(({ id }) => id)),
      own = links.filter((link) => ids.has(link.from))
    put(layout === 'flow' ? layered(part, own, gap) : tree(part, own, gap))
  }
  if (loose.length > 0) put(grid(loose, gap))
  return all
}

const invalid = (message: string) => refuse('invalid', message)

interface Tidied {
  readonly moves: Relocations
  /** The swimlanes that have to grow for this, and their frame. */
  readonly rooms: readonly (typeof update.Type)[]
  /** The connectors that change, as they will be. */
  readonly edges: ReadonlyMap<string, Connector>
  /** What stands above each group, where nothing says it yet. */
  readonly names: readonly NewName[]
}
interface NewName {
  readonly parent: FrameId | null
  readonly label: string
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}
interface Spread {
  readonly targets: Targets
  readonly names: readonly NewName[]
}
/** A thousand frames in one pile. Everybody on the server waits while this is worked out. */
const mostCrowded = 1_010_000
/** The steps in a swimlane, or in all lanes of a frame, or else the frame itself. */
function stepsIn(state: BoardReader, id: FrameId): readonly FrameId[] {
  const { way, columns = [] } = kanbanOf(state, id) ?? {}
  if (way === undefined) return [id]
  const lanes = state.frames.get(id)?.lane === undefined ? columns.map(({ frame }) => frame.id) : [id]
  return lanes.flatMap((lane) => [...(state.children.get(lane) ?? [])])
}
const copyWith = (state: BoardReader, frames: ReadonlyMap<FrameId, Frame>): BoardReader => ({
  title: state.title,
  template: state.template,
  margin: state.margin,
  anchorFor: state.anchorFor,
  addressOf: state.addressOf,
  children: state.children,
  edges: state.edges,
  background: state.background,
  frames,
})
type Problem = Refusal<'invalid' | 'deleted' | 'locked'>
/** Works out new places for the chosen frames, and the sides their connectors use. */
export function autoLayout(state: BoardReader, input: LayoutInput, people: People = []): Tidied | Problem {
  const found = tidied(state, input, people)
  if (!('needs' in found)) return found
  const frames = new Map(state.frames),
    grown = ifReads(needs, found.needs)
  if (grown === undefined) return invalid('These lanes would get too large. Lay out fewer steps at a time')
  for (const { id, ...size } of grown) {
    const lane = frames.get(id)
    if (lane !== undefined) frames.set(id, { ...lane, ...size })
  }
  const kanban = grown[0] && kanbanOf(copyWith(state, frames), grown[0].id),
    after = kanban === undefined ? [] : laid(kanban)
  for (const item of after) frames.set(item.id, item)
  const again = tidied(copyWith(state, frames), input, people)
  if ('needs' in again) return invalid('These lanes are too small for this. Make them larger first')
  if (isRefusal(again)) return again
  const rooms = after.flatMap((item) => {
    const now = state.frames.get(item.id)
    return (now && differing(now, item)) ?? []
  })
  return { ...again, rooms: mustBe(updates, rooms) }
}
const updates = listOf(update)
const needs = listOf(record({ id: objectId, width: extent, height: extent }))
type Need = (typeof needs.Encoded)[number] & { readonly id: FrameId }
function tidied(
  state: BoardReader,
  input: LayoutInput,
  people: People,
): Tidied | Problem | { readonly needs: readonly Need[] } {
  if ((input.layout === 'groups') !== (input.by !== undefined))
    return invalid('The layout "groups" needs by: tag, colour or author. The other layouts take no by')
  const board = new PlacedBoard(state),
    chosen = new Map<FrameId, Placed>()
  for (const asked of input.ids) {
    const id = ifReads(objectId, asked)
    if (id === undefined || !state.frames.has(id)) return refuse('deleted', `There is no frame ${asked}`)
    for (const step of stepsIn(state, id)) {
      const frame = board.seen(step)
      // A frame that its parent hides completely has no place to improve.
      if (frame !== undefined) chosen.set(frame.id, frame)
    }
  }
  const stay = new Set<string>(input.hold)
  let items: Item[] = []
  for (const id of stay) if (!state.frames.has(id as FrameId)) return refuse('deleted', `There is no frame ${id}`)
  let crowd = 0
  for (const frame of chosen.values()) {
    if (frame.entity === 'sequence')
      return invalid('The participants of a sequence diagram keep their order. Leave them out')
    if (stay.has(frame.id) || !board.mayMove(frame) || board.above(frame).some((id) => chosen.has(id))) continue
    crowd += board.at(frame.paint).length
    if (crowd > mostCrowded)
      return invalid('Too many frames lie on top of each other here to do this in one step. Lay out fewer at a time')
    items.push({ frame, box: boxOf(frame), home: homeOf(board, frame, chosen) })
  }
  if (items.length < 2)
    return refuse(
      [...chosen.values()].some((frame) => frame.locked) ? 'locked' : 'invalid',
      'Choose at least two frames that are not locked, inside each other or in a kanban, which gives its cards their places',
    )
  const { by } = input,
    keys = new Map<FrameId, string>()
  if (by !== undefined) {
    const isText = ({ frame }: Item) => frame.style?.preset === 'text'
    for (const item of items) if (!isText(item)) keys.set(item.frame.id, groupOf(item.frame, by, people))
    // The names from the last time go along with their groups. Other texts stay where they are.
    const names = new Set(keys.values())
    items = items.filter((item) => !isText(item) || names.delete(item.frame.label))
    if (keys.size < 2) return invalid('Choose at least two notes or other frames that are not only text')
  }
  const spread = placed(board, items, input, keys)
  if (isRefusal(spread) || !('targets' in spread)) return spread
  const { targets } = spread
  const moves = []
  for (const { frame, box } of items) {
    const item = state.frames.get(frame.id),
      to = targets.get(frame.id)
    if (item === undefined || to === undefined) continue
    const parents = ancestry(state, item.parent)
    if (isRefusal(parents)) return parents
    const at = origin(parents),
      x = Math.round(frame.x + to.x - box.left) - at.x,
      y = Math.round(frame.y + to.y - box.top) - at.y
    if (Math.abs(x - item.x) >= 1 || Math.abs(y - item.y) >= 1)
      moves.push({ id: item.id, before: { x: item.x, y: item.y }, after: { x, y } })
  }
  const settled = ifReads(relocations, moves)
  if (settled === undefined) return invalid('Lay these frames out closer to the middle of the board')
  return { moves: settled, rooms: [], edges: edgesAfter(board, items, settled, input), names: spread.names }
}

/** What the frame lies on. Chosen frames are placed themselves, so they do not count. */
function homeOf(board: PlacedBoard, frame: Placed, chosen: ReadonlyMap<FrameId, Placed>): Placed | undefined {
  const home = board.home(frame)
  return home === undefined || chosen.has(home.id) ? undefined : home
}

function placed(
  board: PlacedBoard,
  items: readonly Item[],
  input: LayoutInput,
  keys: ReadonlyMap<FrameId, string>,
): Spread | Refusal<'invalid'> | { readonly needs: readonly Need[] } {
  const homes = new Map<Placed | undefined, Item[]>()
  for (const item of items) homes.set(item.home, [...(homes.get(item.home) ?? []), item])
  if (input.into !== undefined && homes.size > 1)
    return invalid('These frames lie in different frames. Lay out those of one frame at a time to say where they go')
  const areLanes = input.into === undefined && [...homes.keys()].every((home) => home?.lane !== undefined)
  if (input.layout === 'flow' && (homes.size > 1 || areLanes)) return inLanes(board, items, homes, input)
  const targets: Targets = new Map(),
    names: NewName[] = []
  for (const [home, group] of homes) {
    const spots = asGroup(board, group, home, items, input, keys)
    if (isRefusal(spots)) return spots
    for (const [id, spot] of spots.targets) targets.set(id, spot)
    names.push(...spots.names)
  }
  return { targets, names }
}
function linksAmong(board: PlacedBoard, items: readonly Item[], direction: Direction): readonly Link[] {
  const inside = new Map<FrameId, FrameId>(items.map(({ frame }) => [frame.id, frame.id]))
  const chosenOf = (id: FrameId): FrameId | undefined => {
    const frame = board.frame(id)
    return inside.get(id) ?? (frame === undefined ? undefined : board.above(frame).find((up) => inside.has(up)))
  }
  const links = new Map<string, Link>()
  for (const { from, to, label } of board.state.edges.values()) {
    const [one, two] = [frameOf(from), frameOf(to)]
    if (one === undefined || two === undefined) continue
    const start = chosenOf(one),
      end = chosenOf(two)
    if (start === undefined || end === undefined || start === end) continue
    const room = Math.max(labelRoom(label, direction), links.get(`${start} ${end}`)?.label ?? 0)
    links.set(`${start} ${end}`, { from: start, to: end, label: room })
  }
  return [...links.values()]
}
const size = (box: Region) => ({ width: box.right - box.left, height: box.bottom - box.top })

function asGroup(
  board: PlacedBoard,
  group: readonly Item[],
  home: Placed | undefined,
  items: readonly Item[],
  { layout, direction = layout === 'tree' ? 'down' : 'right', columns, gap = 40, into }: LayoutInput,
  keys: ReadonlyMap<FrameId, string>,
): Spread | Refusal<'invalid'> {
  const way: Direction = isFree(layout) ? 'right' : direction,
    steps = group
      .map((item) => stepOf(item, way))
      .sort((a, b) => a.along - b.along || a.across - b.across || (a.id < b.id ? -1 : 1)),
    links = forward(steps, linksAmong(board, group, way))
  const names: Name[] = [],
    named = new Map<string, Step>()
  for (const { frame } of group) {
    const step = steps.find(({ id }) => id === frame.id)
    if (layout === 'groups' && step !== undefined && !keys.has(frame.id)) named.set(frame.label, step)
  }
  const spots =
    layout === 'groups'
      ? inGroups(steps, keys, named, { gap, columns, width: into?.width }, names)
      : layout === 'grid'
        ? grid(steps, gap, columns ?? columnsFor(steps, gap, into))
        : layout === 'circle'
          ? circle(steps, links, gap)
          : placeAll(steps, links, layout, gap)
  const old = around(group.map(({ box }) => box))
  const places = group.flatMap(({ frame, box }) => {
    const spot = spots.get(frame.id)
    if (spot === undefined) return []
    const { width, height } = size(box),
      isAcross = axisOf(way) === 'right',
      // Against the reading direction the first one stands at the other end.
      along = isBack(way) ? -spot.along - (isAcross ? width : height) : spot.along,
      x = old.left + (isAcross ? along : spot.across),
      y = old.top + (isAcross ? spot.across : along)
    return [{ frame, box: moved(box, x - box.left, y - box.top) }]
  })
  const whole = around([
    ...places.map(({ box }) => box),
    ...names.map(({ along, across, long, wide }) => ({
      left: old.left + along,
      right: old.left + along + long,
      top: old.top + across,
      bottom: old.top + across + wide,
    })),
  ])
  const [first] = group,
    parent = first?.frame.parent ?? null,
    isTogether = group.every(({ frame }) => frame.parent === parent),
    corner = isTogether && parent !== null ? board.frame(parent) : undefined
  const at = (x: number, y: number): Spread => ({
    targets: new Map(places.map(({ frame, box }) => [frame.id, { x: box.left + x, y: box.top + y }])),
    names: names.map(({ label, along, across, long, wide }) => ({
      ...{ parent: corner?.id ?? null, label, width: long, height: wide },
      x: Math.round(old.left + along + x) - (corner?.x ?? 0),
      y: Math.round(old.top + across + y) - (corner?.y ?? 0),
    })),
  })
  if (into !== undefined) {
    const to = moved(whole, into.x - whole.left, into.y - whole.top),
      { width, height } = size(whole)
    if (width > (into.width ?? Infinity) || height > (into.height ?? Infinity))
      return invalid(
        `This needs ${Math.ceil(width)} x ${Math.ceil(height)}. Give it a larger rectangle, or a smaller gap`,
      )
    if (home !== undefined && !holds(roomOf(home), to))
      return invalid(
        `This would stick out of ${board.name(home)}. Choose a place inside it, or take the frames out first`,
      )
    return at(to.left - whole.left, to.top - whole.top)
  }
  // It starts where the frames were, also when it grows to the left or up.
  let x = old.left - whole.left,
    y = old.top - whole.top
  if (home !== undefined) {
    const { width, height } = size(whole),
      paint = roomOf(home),
      room = size(paint)
    if (width > room.width || height > room.height)
      return invalid(
        `${board.name(home)} is too small for this. Make it at least ${Math.ceil(width + 2 * edge)} x ${Math.ceil(height + 2 * edge)} first`,
      )
    const fit = (from: number, to: number, start: number, end: number) => {
      const pad = Math.min(edge, (end - start - (to - from)) / 2)
      return Math.max(start + pad - from, Math.min(0, end - pad - to))
    }
    x += fit(whole.left + x, whole.right + x, paint.left, paint.right)
    y += fit(whole.top + y, whole.bottom + y, paint.top, paint.bottom)
  }
  const block = moved(whole, x, y),
    others = obstacles(board, items, block, home)
  const clear = wayClear(block, others, gap, home && roomOf(home)) ?? { x: 0, y: 0 }
  return at(x + clear.x, y + clear.y)
}
/** Whether the connectors have no say in where the frames go, or no one direction. */
const isFree = (layout: LayoutInput['layout']): boolean =>
  layout === 'grid' || layout === 'circle' || layout === 'groups'
/** As many columns as fit into a rectangle, if there is one. */
function columnsFor(steps: readonly Step[], gap: number, into: LayoutInput['into']): number | undefined {
  if (into?.width === undefined) return undefined
  const long = new Map(steps.map((step) => [step.id, step.long]))
  for (let count = steps.length; count > 1; count--) {
    const ends = [...grid(steps, gap, count)].map(([id, { along }]) => along + (long.get(id) ?? 0))
    if (Math.max(...ends) <= into.width) return count
  }
  return 1
}
/** Frames that stay where they are and are not the ground this group stands on. */
function obstacles(board: PlacedBoard, items: readonly Item[], start: Region, home: Placed | undefined) {
  const going = new Set<FrameId>(items.map(({ frame }) => frame.id))
  return (at: Region): readonly Region[] =>
    board
      .at(at)
      .filter(
        (other) =>
          meet(at, other.paint) &&
          !board.isInk(other) &&
          !going.has(other.id) &&
          !board.above(other).some((id) => going.has(id)) &&
          !(home === undefined ? holds(other.paint, start) : other === home || holds(other.paint, roomOf(home))),
      )
      .map(({ paint }) => paint)
}

/** A flow through lanes: the step decides the column, and the lane decides the row. */
function inLanes(
  board: PlacedBoard,
  items: readonly Item[],
  homes: ReadonlyMap<Placed | undefined, readonly Item[]>,
  { direction, gap = 40 }: LayoutInput,
): Spread | Refusal<'invalid'> | { readonly needs: readonly Need[] } {
  const lanes = [...homes.keys()].filter((home) => home !== undefined)
  if (lanes.length < homes.size)
    return invalid(
      `Some of these frames lie in ${board.name(lanes[0] ?? { id: '', label: '' })} and some in no frame. Choose one or the other`,
    )
  const apart = (start: 'left' | 'top', end: 'right' | 'bottom') => {
    const sorted = lanes.map(roomOf).sort((a, b) => a[start] - b[start])
    return sorted.every((lane, i) => i === 0 || lane[start] >= (sorted[i - 1]?.[end] ?? 0) - 1)
  }
  const ways = new Set(lanes.map(({ lane }) => lane)),
    [only] = ways.size === 1 ? ways : []
  const across: Axis | undefined =
    only === 'down' && apart('left', 'right')
      ? 'down'
      : apart('top', 'bottom')
        ? 'right'
        : apart('left', 'right')
          ? 'down'
          : undefined
  if (across === undefined)
    return invalid('These frames lie in frames that cover each other. Lay out one of them at a time')
  if (direction !== undefined && direction !== across)
    return invalid(
      across === 'right'
        ? 'These lanes lie above each other, so the flow goes to the right'
        : 'These lanes stand side by side, so the flow goes down',
    )
  const isRight = across === 'right',
    steps = items.map((item) => stepOf(item, across)).sort((a, b) => a.along - b.along || a.across - b.across),
    links = forward(steps, linksAmong(board, items, across)),
    ranks = ranksOf(steps, links)
  const inside = lanes.map(roomOf).map((paint) => (isRight ? paint.left : paint.top)),
    start = Math.max(Math.min(...steps.map((step) => step.along)), ...inside.map((at) => at + edge)),
    end = Math.min(...lanes.map(roomOf).map((paint) => (isRight ? paint.right : paint.bottom))) - edge
  const roomy = columns(steps, links, ranks, gap * 2),
    longOf = (all: typeof roomy) => (all.at(-1)?.start ?? 0) + (all.at(-1)?.long ?? 0),
    tight = columns(steps, links, ranks, Math.max(gap, 30)),
    places = start + longOf(roomy) <= end ? roomy : tight,
    isTooLong = start + longOf(places) > end
  const cellsOf = (group: readonly Item[]) => {
    const cells = new Map<number, Step[]>()
    for (const step of group.map((item) => stepOf(item, across)))
      cells.set(ranks.get(step.id) ?? 0, [...(cells.get(ranks.get(step.id) ?? 0) ?? []), step])
    return cells
  }
  const wideOf = (cell: readonly Step[]) => cell.reduce((sum, step) => sum + step.wide + gap, -gap),
    long = Math.ceil(start - Math.min(...inside) + longOf(roomy) + edge)
  // Swimlanes make room for what is in them, so that nobody has to work out sizes first.
  if (lanes.every((lane) => lane.lane !== undefined && lane.parent === lanes[0]?.parent)) {
    const needs = [...homes].flatMap(([lane, group]) => {
      if (lane === undefined) return []
      const room = size(roomOf(lane)),
        wide = Math.ceil(Math.max(...[...cellsOf(group).values()].map(wideOf)) + 2 * edge),
        next = isRight ? { width: long, height: wide } : { width: wide, height: long },
        more = { width: Math.max(0, next.width - room.width), height: Math.max(0, next.height - room.height) }
      if (isTooLong ? more.width + more.height === 0 : (isRight ? more.height : more.width) === 0) return []
      if (!isTooLong) more[isRight ? 'width' : 'height'] = 0
      return { id: lane.id, width: lane.width + more.width, height: lane.height + more.height }
    })
    if (needs.length > 0) return { needs }
  }
  const targets: Targets = new Map(),
    order = new Map(steps.map((step, i) => [step.id, i]))
  for (const [lane, group] of homes) {
    if (lane === undefined) continue
    const paint = roomOf(lane),
      from = isRight ? paint.top : paint.left,
      to = isRight ? paint.bottom : paint.right
    const stood: Region[] = [],
      stays = obstacles(board, items, paint, lane)
    for (const [rank, cell] of cellsOf(group)) {
      const place = places[rank] ?? { start: 0, long: 0 },
        needs = wideOf(cell)
      if (needs > to - from || isTooLong) {
        const room = size(paint),
          wide = Math.ceil(Math.max(needs + 2 * edge, to - from))
        return invalid(
          `${board.name(lane)} is ${Math.round(room.width)} x ${Math.round(room.height)}, which is too small for this. Make the lanes at least ${isRight ? `${long} wide and this one ${wide} high` : `${long} high and this one ${wide} wide`} first`,
        )
      }
      let at = (from + to - needs) / 2
      for (const step of cell.sort((a, b) => a.across - b.across || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))) {
        const along = start + place.start + (place.long - step.long) / 2
        const box = isRight
          ? { left: along, right: along + step.long, top: at, bottom: at + step.wide }
          : { left: at, right: at + step.wide, top: along, bottom: along + step.long }
        const clear = wayClear(box, (spot) => [...stays(spot), ...stood.filter((one) => meet(spot, one))], edge, paint)
        const stand = clear === undefined ? box : moved(box, clear.x, clear.y)
        stood.push(stand)
        const frame = mustBe(objectId, step.id)
        targets.set(frame, { x: stand.left, y: stand.top })
        at += step.wide + gap
      }
    }
  }
  return { targets, names: [] }
}

/** A connector between chosen frames goes round others that are at most this far from them. */
export const far = 400
/**
 * Going round frames takes long to work out, and everybody waits for this. After so many of those, connectors get
 * the usual sides. The check names the ones that run through a frame.
 */
const mostHard = 40
/** What it costs a connector to end where another one starts, so that nobody can tell the two apart. */
export const mixed = 600
type Ended = Box & Pick<Frame, 'id'>
/** Gives connectors the sides that suit the places of their frames, one after the other. */
export function sidesOn(board: PlacedBoard, way: Direction | undefined) {
  const { wayOf, clearest } = connectorWays(board),
    pairs = new Map<string, number>(),
    leaving = new Set<string>(),
    arriving = new Set<string>()
  const spotOf = (end: End) => ('id' in end ? `${end.id} ${end.side}` : '')
  const extra = ({ from, to }: Connector) =>
    (arriving.has(spotOf(from)) ? mixed : 0) + (leaving.has(spotOf(to)) ? mixed : 0)
  let hard = 0
  const best = (edge: Connector, from: Ended, to: Ended, way: Direction | undefined): Connector => {
    const [leave, arrive] = facingSides(from, to, way)
    const usual = { ...edge, from: turnedTo(edge.from, leave), to: turnedTo(edge.to, arrive) }
    const pair = [from.id, to.id].sort().join(' '),
      beside = pairs.get(pair) ?? 0
    pairs.set(pair, beside + 1)
    // A second connector between the same two goes round the outside, or it would lie on the first.
    const outside = (
      leave === 'left' || leave === 'right' ? (['top', 'bottom'] as const) : (['right', 'left'] as const)
    )[beside - 1]
    const wanted =
      outside === undefined ? usual : { ...edge, from: turnedTo(edge.from, outside), to: turnedTo(edge.to, outside) }
    if (hard >= mostHard) return wanted
    const found = wayOf(wanted),
      isUnclear = found === undefined || found.over.length > 0 || extra(wanted) > 0
    if (isUnclear || found.turns > 2) hard++
    return isUnclear ? (clearest(edge, extra) ?? wanted) : wanted
  }
  /** Part of a diagram can go another way than the rest. */
  return (edge: Connector, from: Ended, to: Ended, itsWay = way): Connector => {
    const turned = best(edge, from, to, itsWay)
    leaving.add(spotOf(turned.from))
    arriving.add(spotOf(turned.to))
    // An end that finds its side by itself goes on doing so where that comes to the same.
    return {
      ...turned,
      from: freed(edge.from, turned.from, facing(from, to, false)),
      to: freed(edge.to, turned.to, facing(to, from, false)),
    }
  }
}
const freed = (before: End, after: End, byItself: string): End =>
  'id' in before && before.side === 'auto' && 'id' in after && after.side === byItself ? before : after
/**
 * Connectors after the frames have moved. Between chosen frames they get the sides that suit the new places. Bends
 * were made for the old places, so they go when the two ends have moved apart, together or past each other.
 */
function edgesAfter(
  board: PlacedBoard,
  items: readonly Item[],
  moves: Relocations,
  { layout, direction }: LayoutInput,
): ReadonlyMap<string, Connector> {
  const { state } = board,
    frames = new Map<FrameId, Frame>(state.frames)
  const gone = new Map<FrameId, { readonly x: number; readonly y: number }>()
  for (const { id, before, after } of moves) {
    const item = frames.get(id)
    if (item !== undefined) frames.set(id, { ...item, ...after })
    gone.set(id, { x: after.x - before.x, y: after.y - before.y })
  }
  const { left, top, right, bottom } = around(
    items.map(({ frame, box }) => moved(box, gone.get(frame.id)?.x ?? 0, gone.get(frame.id)?.y ?? 0)),
  )
  const after = new PlacedBoard(copyWith(state, frames), {
    left: left - far,
    top: top - far,
    right: right + far,
    bottom: bottom + far,
  })
  const chosen = new Set<FrameId>(items.map(({ frame }) => frame.id)),
    changed = new Map<string, Connector>()
  const isApart = (edge: Connector): boolean => {
    const [from, to] = [edge.from, edge.to].map((end) => {
      const [then, now] = [board, after].map((one) => boxAt(end, (id) => one.frame(mustBe(objectId, id))))
      return then === undefined || now === undefined ? undefined : { x: now.x - then.x, y: now.y - then.y }
    })
    return from !== undefined && to !== undefined && Math.hypot(from.x - to.x, from.y - to.y) > 0.5
  }
  const turn = sidesOn(after, isFree(layout) ? undefined : (direction ?? (layout === 'tree' ? 'down' : undefined)))
  for (const before of state.edges.values()) {
    const ends = framesOf(before).flatMap((id) => after.frame(id) ?? [])
    // A connector on a locked frame may not change.
    if (before.semantic?.kind === 'message' || !ends.every((frame) => after.mayChange(frame))) continue
    const { via, ...straight } = before,
      edge: Connector = via !== undefined && isApart(before) ? straight : before
    const [from, to] = ends
    if (from === undefined || to === undefined || !chosen.has(from.id) || !chosen.has(to.id)) {
      if (edge !== before) changed.set(edge.id, edge)
      continue
    }
    // Bends that still fit belong to the sides they were made for.
    if (edge.via !== undefined) continue
    const best = turn(edge, from, to)
    if (edge !== before || sideOf(best.from) !== sideOf(before.from) || sideOf(best.to) !== sideOf(before.to))
      changed.set(best.id, best)
  }
  return changed
}
const sideOf = (end: End) => ('id' in end ? end.side : undefined)
const turnedTo = (end: End, side: Exclude<ReturnType<typeof sideOf>, undefined>): End =>
  'id' in end ? { ...end, side } : end
type Side = 'left' | 'right' | 'top' | 'bottom'
interface Box {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}
const mirrored = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const
function facingSides(from: Box, to: Box, way: Direction | undefined): readonly [Side, Side] {
  if (way === 'left' || way === 'up') {
    // The same as the other way round, seen in a mirror.
    const seen = (box: Box): Box =>
        way === 'left' ? { ...box, x: -box.x - box.width } : { ...box, y: -box.y - box.height },
      back = (side: Side): Side => ((side === 'left' || side === 'right') === (way === 'left') ? mirrored[side] : side),
      [leave, arrive] = facingSides(seen(from), seen(to), axisOf(way))
    return [back(leave), back(arrive)]
  }
  const right = to.x - from.x - from.width,
    left = from.x - to.x - to.width,
    down = to.y - from.y - from.height,
    up = from.y - to.y - to.height
  if (way !== 'down' && right >= 0) return ['right', 'left'] as const
  if (down >= 0) return ['bottom', 'top'] as const
  if (right >= 0) return ['right', 'left'] as const
  // It goes back, so it leaves the way free for the arrows that go on.
  if (up >= 0 && (way === undefined || left < 0)) return ['top', 'bottom'] as const
  return way === 'down'
    ? (['right', 'right'] as const)
    : left >= 0 && way === undefined
      ? (['left', 'right'] as const)
      : (['bottom', 'bottom'] as const)
}
