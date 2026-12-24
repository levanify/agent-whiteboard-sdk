import {
  type Artwork,
  type BoardReader,
  type Connector,
  deletionOf,
  isRefusal,
  lanesSized,
  type Route,
  scaledInk,
} from '@agent-whiteboard/engine'
import { around, type Box, type Chosen, meet, type Picked, type Point, turnedBy, waysOf } from './chosen.ts'
import type { Command, WorldFrame } from './frame-properties.tsx'

/** Frames of one group stand together as one unit. */
export function unitsOf(roots: readonly WorldFrame[]): readonly (readonly WorldFrame[])[] {
  const units = Object.values(Object.groupBy(roots, (frame) => frame.group ?? frame.id)).map((unit) => unit ?? [])
  return units.length === 1 ? roots.map((frame) => [frame]) : units
}
// Eighths add up without rounding, so a frame inside another one lands on the very place asked for.
export const eighth = (n: number): number => Math.round(n * 8) / 8
/** Lines that are attached at both ends follow their frames by themselves. */
export function moving({ roots, lines }: Picked, by: Point): readonly Command[] {
  if (by.x === 0 && by.y === 0) return []
  return [
    ...roots.map(({ id, x, y }) => ({ edit: 'moveFrame' as const, id, x: eighth(x + by.x), y: eighth(y + by.y) })),
    ...(lines.length === 0 ? [] : [{ edit: 'moveConnectors' as const, ids: lines.map((edge) => edge.id), ...by }]),
  ]
}

/** What a box is pulled at: a corner, or a side that takes only the width or the height along. */
export type Corner = 'nw' | 'ne' | 'sw' | 'se' | 'n' | 'e' | 's' | 'w'
/** The directions in which this one can be pulled. */
export const axesOf = (corner: Corner): readonly ('x' | 'y')[] =>
  corner === 'n' || corner === 's' ? ['y'] : corner === 'e' || corner === 'w' ? ['x'] : ['x', 'y']
const least = 16
/** The box after one of its corners or sides was dragged. */
export function resized(
  box: Box,
  corner: Corner,
  by: Point,
  { keepsShape, fromMiddle }: { readonly keepsShape: boolean; readonly fromMiddle: boolean },
): Box {
  const isWest = corner.endsWith('w'),
    isNorth = corner.startsWith('n'),
    axes = axesOf(corner),
    times = fromMiddle ? 2 : 1,
    wide = axes.includes('x') ? by.x : 0,
    high = axes.includes('y') ? by.y : 0
  let width = Math.max(Math.min(least, box.width), Math.round(box.width + (isWest ? -wide : wide) * times)),
    height = Math.max(Math.min(least, box.height), Math.round(box.height + (isNorth ? -high : high) * times))
  if (keepsShape) {
    const across = width / box.width,
      down = height / box.height,
      wanted = Math.abs(across - 1) > Math.abs(down - 1) ? across : down
    const scale = Math.max(wanted, Math.min(1, least / Math.min(box.width, box.height)))
    width = box.width * scale
    height = box.height * scale
  }
  const place = (from: number, before: number, after: number, isFar: boolean) =>
    fromMiddle ? from + (before - after) / 2 : isFar ? from + before - after : from
  return {
    x: place(box.x, box.width, width, isWest),
    y: place(box.y, box.height, height, isNorth),
    width,
    height,
  }
}
/** The same for a box that is turned around its middle: it grows along its own sides. */
export function resizedAsTurned(
  box: Box,
  corner: Corner,
  by: Point,
  { degrees, ...how }: { readonly degrees: number; readonly keepsShape: boolean; readonly fromMiddle: boolean },
): Box {
  if (degrees === 0) return resized(box, corner, by, how)
  const to = resized(box, corner, turnedBy(by, -degrees), how),
    middle = { x: to.x - box.x + (to.width - box.width) / 2, y: to.y - box.y + (to.height - box.height) / 2 }
  const stays = turnedBy(middle, degrees)
  return { ...to, x: to.x + stays.x - middle.x, y: to.y + stays.y - middle.y }
}
/** How far what is chosen is turned. Several things together keep an upright box. */
export const turnOf = ({ roots, lines }: Picked): number =>
  roots.length === 1 && lines.length === 0 ? (roots[0]?.style?.degrees ?? 0) : 0
const isDrawn = ({ artwork }: WorldFrame): boolean => artwork !== undefined && artwork.kind !== 'link'
/** Pictures and drawings cannot be stretched. */
export const keepsShape = (frames: readonly WorldFrame[]): boolean => frames.some(isDrawn)
export type Placed = Box & { readonly artwork?: Artwork }
/** Where each frame goes when the box around them all changes. */
export function scaled(
  roots: readonly WorldFrame[],
  from: Box,
  to: Box,
  frames: readonly WorldFrame[] = [],
): ReadonlyMap<string, Placed> {
  const across = to.width / from.width,
    down = to.height / from.height,
    pools = waysOf(frames)
  return new Map(
    roots.map((frame) => {
      const { artwork } = frame,
        width = Math.max(1 / 8, eighth(frame.width * across)),
        x = eighth(to.x + (frame.x - from.x) * across),
        y = eighth(to.y + (frame.y - from.y) * down)
      // A kanban is as large as its columns, and swimlanes only change by themselves.
      if (frame.kanban === 'board' || (roots.length > 1 && pools.has(frame.id)))
        return [frame.id, { x, y, width: frame.width, height: frame.height }]
      if (artwork?.kind === 'ink') return [frame.id, { x, y, ...scaledInk(artwork, frame.width, frame.height, width) }]
      const height =
        artwork?.kind === 'picture'
          ? (width * artwork.down) / artwork.across
          : Math.max(1 / 8, eighth(frame.height * down))
      return [frame.id, { x, y, width, height }]
    }),
  )
}
/** The loose ends and the bends of a line after the box around it changed. */
export function stretched(edge: Connector, path: Route, from: Box, to: Box) {
  const place = ({ x, y }: Point): Point => ({
    x: eighth(to.x + ((x - from.x) * to.width) / from.width),
    y: eighth(to.y + ((y - from.y) * to.height) / from.height),
  })
  return {
    ...('id' in edge.from ? {} : { from: place(edge.from) }),
    ...('id' in edge.to ? {} : { to: place(edge.to) }),
    ...(path.bends.length === 0 ? {} : { bends: path.bends.map(place) }),
  }
}
/** The bends are put in place last, since they go along with the ends. */
export const stretching = (id: string, { bends, ...ends }: ReturnType<typeof stretched>): readonly Command[] => [
  { edit: 'reconnectFrames', id, ...ends },
  ...(bends === undefined ? [] : [{ edit: 'bendConnector' as const, id, bends }]),
]
/** Where lanes and their frame are while one of them is resized. None gets smaller than what is in it. */
export function withLanes(
  reader: BoardReader,
  roots: readonly WorldFrame[],
  placed: ReadonlyMap<string, Placed>,
): ReadonlyMap<string, Placed> {
  const [root] = roots,
    to = root && placed.get(root.id)
  if (root === undefined || to === undefined || roots.length > 1) return placed
  const sized = lanesSized(reader, root.id, to, true)
  if (isRefusal(sized)) return placed
  const { x, y } =
    root.lane === undefined ? to : { x: root.x - rootIn(reader, root).x, y: root.y - rootIn(reader, root).y }
  return new Map(
    sized.frames.map((one) => {
      const { width, height } = one,
        isPool = one.lane === undefined
      return [one.id, { x: isPool ? x : x + one.x, y: isPool ? y : y + one.y, width, height }]
    }),
  )
}
const rootIn = (reader: BoardReader, { id }: WorldFrame): Point => reader.frames.get(id) ?? { x: 0, y: 0 }
export function resizing(
  roots: readonly WorldFrame[],
  placed: ReadonlyMap<string, Placed>,
  frames: readonly WorldFrame[] = [],
): readonly Command[] {
  const pools = waysOf(frames)
  return roots.flatMap((frame) => {
    const { id } = frame,
      to = placed.get(id)
    if (to === undefined) return []
    const { x, y, width, height } = to,
      edits: Command[] = []
    const isLane = frame.lane !== undefined && frame.parent !== null
    if (isLane || pools.has(id)) {
      const size = {
        ...(width === frame.width ? {} : { width }),
        ...(height === frame.height ? {} : { height }),
      }
      if (Object.keys(size).length > 0) edits.push({ edit: 'sizeLane', id, ...size })
      // A lane has its place from the others.
      if (isLane) return edits
    } else if (width !== frame.width || height !== frame.height)
      edits.push(isDrawn(frame) ? { edit: 'resizePicture', id, width } : { edit: 'resizeFrame', id, width, height })
    if (x !== frame.x || y !== frame.y) edits.push({ edit: 'moveFrame', id, x, y })
    if (frame.kanban === 'column' && edits.length > 0) edits.push({ edit: 'tidyKanban', id })
    return edits
  })
}
/** Each frame wider or higher by itself, from its top left corner. A picture and a drawing keep their shape. */
export const sizing = (
  roots: readonly WorldFrame[],
  by: Point,
  frames: readonly WorldFrame[] = [],
): readonly Command[] =>
  roots.flatMap((frame) => {
    const { x, y, width, height } = frame,
      to = resized({ x, y, width, height }, 'se', by, { keepsShape: isDrawn(frame), fromMiddle: false })
    return resizing([frame], scaled([frame], frame, to, frames), frames)
  })

/** In rows and columns with the same space between them, in the order they are read. */
export function tidying(roots: readonly WorldFrame[]): readonly Command[] {
  const gap = 20
  const units = unitsOf(roots).flatMap((frames) => {
    const box = around(frames)
    return box === undefined ? [] : [{ frames, box }]
  })
  const whole = around(units.map((unit) => unit.box))
  if (whole === undefined) return []
  const rows: (typeof units)[] = []
  for (const unit of units.toSorted((a, b) => a.box.y + a.box.height / 2 - b.box.y - b.box.height / 2)) {
    const row = rows.at(-1),
      first = row?.[0]
    if (first !== undefined && unit.box.y + unit.box.height / 2 < first.box.y + first.box.height) row?.push(unit)
    else rows.push([unit])
  }
  // One row stays a row and one column stays a column.
  const columns =
    rows.length === 1 || rows.length === units.length ? (rows[0]?.length ?? 1) : Math.ceil(Math.sqrt(units.length))
  const width = Math.max(...units.map((unit) => unit.box.width)) + gap,
    height = Math.max(...units.map((unit) => unit.box.height)) + gap
  return rows
    .flatMap((row) => row.toSorted((a, b) => a.box.x - b.box.x))
    .flatMap(({ frames, box }, place) =>
      moving(
        { roots: frames, lines: [] },
        {
          x: whole.x + (place % columns) * width - box.x,
          y: whole.y + Math.floor(place / columns) * height - box.y,
        },
      ),
    )
}

export type Way = 'front' | 'forward' | 'backward' | 'back'
/**
 * Frames above or below the others beside them. One step goes past the next one they cover or are covered by, since
 * passing any other one shows no difference. Locked frames are not passed.
 */
export function ordering(roots: readonly WorldFrame[], frames: readonly WorldFrame[], way: Way): readonly Command[] {
  const isUp = way === 'front' || way === 'forward',
    position = isUp ? 'above' : 'below',
    chosen = new Set<string>(roots.map((frame) => frame.id)),
    edits: Command[] = []
  for (const parent of new Set(roots.map((frame) => frame.parent))) {
    // From the side they go to, so that each one is next to what it has to pass.
    const order = frames.filter((frame) => frame.parent === parent),
      ahead: WorldFrame[] = []
    if (isUp) order.reverse()
    for (const frame of order) {
      if (!chosen.has(frame.id)) {
        if (!frame.locked) ahead.push(frame)
        continue
      }
      const target = way === 'front' || way === 'back' ? ahead[0] : ahead.findLast((one) => meet(one, frame))
      if (target !== undefined) edits.push({ edit: 'stackFrame', id: frame.id, relativeTo: target.id, position })
    }
  }
  return edits
}

const newGroup = (): string => `g_${crypto.randomUUID().replaceAll('-', '')}`
export function grouping(roots: readonly WorldFrame[]): readonly Command[] {
  const group = newGroup()
  return roots.map(({ id }) => ({ edit: 'groupFrame', id, group }))
}
export const ungrouping = (roots: readonly WorldFrame[]): readonly Command[] =>
  roots.filter((frame) => frame.group !== undefined).map(({ id }) => ({ edit: 'groupFrame', id, group: null }))
export const locking = (frames: readonly WorldFrame[], locked: boolean): readonly Command[] =>
  frames.filter((frame) => frame.locked !== locked).map(({ id }) => ({ edit: 'lockFrame', id, locked }))
const letterSizes = [
  6, 8, 10, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 56, 64, 80, 96, 128, 160, 200, 300, 400, 600, 1000,
]
/** The next larger or smaller letters for each frame. Those at the end of the row stay. */
export function lettering(frames: readonly WorldFrame[], way: 1 | -1): readonly Command[] {
  const bySize = new Map<number, string[]>()
  for (const { id, style, artwork } of frames) {
    const now = style?.size ?? 14,
      next = way > 0 ? letterSizes.find((size) => size > now) : letterSizes.findLast((size) => size < now)
    if (artwork === undefined && next !== undefined) bySize.set(next, [...(bySize.get(next) ?? []), id])
  }
  return [...bySize].map(([size, ids]) => ({ edit: 'restyleFrames', ids, set: { size } }))
}
export const hiding = (frames: readonly WorldFrame[], hidden: boolean): readonly Command[] =>
  frames.filter((frame) => (frame.hidden ?? false) !== hidden).map(({ id }) => ({ edit: 'hideFrame', id, hidden }))

export function deleting(
  reader: BoardReader,
  roots: readonly WorldFrame[],
  edges: readonly Connector[],
  chosen: Chosen,
): readonly Command[] {
  const lines = edges.filter((edge) => chosen.has(edge.id))
  return deletionOf(reader, ...[...roots, ...lines].map(({ id }) => id))
}
