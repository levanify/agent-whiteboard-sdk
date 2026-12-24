import {
  around,
  type BoardReader,
  type Box,
  type Connector,
  framesOf,
  isRefusal,
  type Route,
  reachOf,
  routeEach,
} from '@agent-whiteboard/engine'
import type { WorldFrame } from './frame-properties.tsx'

/** The IDs of the chosen frames (b_...) and connectors (e_...). */
export type Chosen = ReadonlySet<string>
export const nothing: Chosen = new Set()
/** What there is to change of a choice: the outermost frames, and the lines that do not just follow their frames. */
export interface Picked {
  readonly roots: readonly WorldFrame[]
  readonly lines: readonly Connector[]
  /** All lines of the board, which share the sides of the frames with these. */
  readonly among?: readonly Connector[]
}

export interface Point {
  readonly x: number
  readonly y: number
}
export { around, type Box }
export const meet = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
export const holds = (a: Box, b: Box): boolean =>
  a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height

/** Whether a point is on a frame, as far as it is turned. */
export function isOn(frame: Box & Pick<WorldFrame, 'style'>, point: Point): boolean {
  const { x, y, width, height, style } = frame,
    middle = { x: x + width / 2, y: y + height / 2 },
    away = turnedBy({ x: point.x - middle.x, y: point.y - middle.y }, -(style?.degrees ?? 0))
  return Math.abs(away.x) <= width / 2 && Math.abs(away.y) <= height / 2
}
/** Around the corner of the board. */
export const turnedBy = ({ x, y }: Point, degrees: number): Point => {
  if (degrees === 0) return { x, y }
  const angle = (degrees * Math.PI) / 180
  return { x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) }
}

/** A part of the board that chooses what is in it. */
export interface Area {
  readonly holds: (box: Box) => boolean
  readonly meets: (box: Box) => boolean
  /** Whether a line goes through it. */
  readonly passes: (points: readonly Point[]) => boolean
}
export const boxArea = (area: Box): Area => ({
  holds: (box) => holds(area, box),
  meets: (box) => meet(area, box),
  passes: (points) =>
    points.some((point, i) => {
      const from = points[i - 1] ?? point
      return meet(area, {
        x: Math.min(from.x, point.x),
        y: Math.min(from.y, point.y),
        width: Math.max(1, Math.abs(from.x - point.x)),
        height: Math.max(1, Math.abs(from.y - point.y)),
      })
    }),
})

/** What of the choice is still on the board. */
export function present(chosen: Chosen, byId: ReadonlyMap<string, WorldFrame>, edges: readonly Connector[]): Chosen {
  const joined = new Set<string>(edges.map((edge) => edge.id))
  return new Set([...chosen].filter((id) => byId.has(id) || joined.has(id)))
}
/** The chosen frames, without those that are inside another chosen one and go where it goes. */
export function outermost(chosen: Chosen, frames: readonly WorldFrame[]): readonly WorldFrame[] {
  const taken = new Set<string>()
  return frames.filter((frame) => {
    const isInside = frame.parent !== null && taken.has(frame.parent)
    if (isInside || chosen.has(frame.id)) taken.add(frame.id)
    return !isInside && chosen.has(frame.id)
  })
}
export const picked = (chosen: Chosen, frames: readonly WorldFrame[], edges: readonly Connector[]): Picked => ({
  roots: outermost(chosen, frames),
  lines: edges.filter((edge) => chosen.has(edge.id) && framesOf(edge).length < 2),
  among: edges,
})
/** The lines that can be drawn, each with its way over the board. For some of the lines, say `among` which they are. */
export const drawn = (
  edges: readonly Connector[],
  frames: readonly WorldFrame[],
  among: readonly Connector[] = edges,
): readonly { readonly edge: Connector; readonly path: Route }[] =>
  (edges.length === 0 ? [] : routeEach(edges, frames, among)).flatMap(({ edge, path }) =>
    isRefusal(path) ? [] : [{ edge, path }],
  )
/** The places of lines, to move and resize them with frames. */
export const reaches = (
  edges: readonly Connector[],
  frames: readonly WorldFrame[],
  among?: readonly Connector[],
): readonly Box[] => drawn(edges, frames, among).map(({ path }) => reachOf(path))
/** Frames with everything in them. */
export function withInsides(roots: readonly WorldFrame[], frames: readonly WorldFrame[]): ReadonlySet<string> {
  const all = new Set<string>(roots.map((frame) => frame.id))
  for (const frame of frames) if (frame.parent !== null && all.has(frame.parent)) all.add(frame.id)
  return all
}
/** What stands in a kanban, which gives each thing its place, and the lanes in a frame with swimlanes. */
export function seatedIn(frames: readonly WorldFrame[]): ReadonlySet<string> {
  const holders = new Set<string | null>(frames.filter((frame) => frame.kanban !== undefined).map((frame) => frame.id))
  return new Set(
    frames
      .filter((frame) => holders.has(frame.parent) || (frame.lane !== undefined && frame.parent !== null))
      .map((frame) => frame.id),
  )
}
/** Which way the lanes lie in each frame that has some. */
export const waysOf = (frames: readonly WorldFrame[]): ReadonlyMap<string, NonNullable<WorldFrame['lane']>> =>
  new Map(frames.flatMap(({ parent, lane }) => (parent === null || lane === undefined ? [] : [[parent, lane]])))
/** Swimlanes stand straight. */
export const isTurnable = (frames: readonly WorldFrame[], { id, lane }: WorldFrame): boolean =>
  lane === undefined && !waysOf(frames).has(id)
/** What has a size that can be changed. A kanban decides how large it and its cards are, and only its columns can be made
 * wider, one at a time. Swimlanes make room for each other, also one at a time. */
export function resizableOf(roots: readonly WorldFrame[], frames: readonly WorldFrame[], chosen: number) {
  const seated = seatedIn(frames)
  return roots.filter((frame) =>
    seated.has(frame.id)
      ? (frame.kanban === 'column' || frame.lane !== undefined) && chosen === 1
      : !(frame.kanban === 'board' && chosen === 1),
  )
}
export function groupMates(frame: WorldFrame, frames: readonly WorldFrame[]): readonly string[] {
  return frame.group === undefined
    ? [frame.id]
    : frames.filter((other) => other.group === frame.group).map((other) => other.id)
}
/** Pressing a frame means its whole group, unless a part of that group is what is chosen already. */
export function pressed(frame: WorldFrame, chosen: Chosen, frames: readonly WorldFrame[]): readonly string[] {
  const group = groupMates(frame, frames)
  const isInside = chosen.size > 0 && chosen.size < group.length && [...chosen].every((id) => group.includes(id))
  return isInside ? [frame.id] : group
}
export function toggled(chosen: Chosen, ids: readonly string[]): Chosen {
  const next = new Set(chosen)
  if (ids.every((id) => next.has(id))) for (const id of ids) next.delete(id)
  else for (const id of ids) next.add(id)
  return next
}
/** Everything that is not locked. What is inside a frame comes with it. */
export function everything(frames: readonly WorldFrame[], edges: readonly Connector[]): Chosen {
  return new Set([
    ...frames.filter((frame) => frame.parent === null && !frame.locked).map((frame) => frame.id),
    ...edges.map((edge) => edge.id),
  ])
}
/** All that is not chosen now. A frame that holds something chosen stays out, or that would be chosen again with it. */
export function others(chosen: Chosen, frames: readonly WorldFrame[], edges: readonly Connector[]): Chosen {
  const held = new Set<string>(chosen),
    parents = new Map<string, string | null>(frames.map((frame) => [frame.id, frame.parent]))
  for (const id of chosen)
    for (let up = parents.get(id); up !== undefined && up !== null; up = parents.get(up)) held.add(up)
  return new Set([...everything(frames, edges)].filter((id) => !held.has(id)))
}
/**
 * What a box or a loop drawn over the board chooses: all it touches. A frame that holds others has to be all inside,
 * so that one can draw in it.
 */
export function within(
  area: Area,
  frames: readonly WorldFrame[],
  edges: readonly Connector[],
  fixed: ReadonlySet<string>,
): Chosen {
  const parents = new Set<string | null>(frames.map((frame) => frame.parent)),
    found = new Set<string>()
  for (const frame of frames) {
    if (frame.locked || fixed.has(frame.id)) continue
    if (parents.has(frame.id) ? area.holds(frame) : area.meets(frame))
      for (const id of groupMates(frame, frames)) found.add(id)
  }
  return new Set([
    ...outermost(found, frames).map((frame) => frame.id),
    ...drawn(edges, frames)
      .filter(({ path }) => area.passes(path.points))
      .map(({ edge }) => edge.id),
  ])
}
/** The outermost frames and the loose lines that were not on the board before. */
export function addedTo(reader: BoardReader, before: ReadonlySet<string>): Chosen {
  const frames = [...reader.frames.values()].filter(
      (frame) => !before.has(frame.id) && (frame.parent === null || before.has(frame.parent)),
    ),
    lines = [...reader.edges.values()].filter((edge) => !before.has(edge.id) && framesOf(edge).length < 2)
  return new Set([...frames, ...lines].map((item) => item.id))
}
export const allIn = (reader: BoardReader): ReadonlySet<string> =>
  new Set([...reader.frames.keys(), ...reader.edges.keys()])
