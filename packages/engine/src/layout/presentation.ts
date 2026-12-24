import type { Frame, FrameId } from '../model/frame.ts'
import type { Region } from '../model/viewport.ts'
import { labelRoom, labelsOf } from './line-labels.ts'
import { branchBox, mapDiagram } from './mind-map.ts'
import { type Route, reachOf } from './routes.ts'

export interface Box {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}
type Seen = Box & Pick<Frame, 'id' | 'parent' | 'hidden' | 'branches' | 'mapStyle' | 'slide' | 'staged' | 'style'>

/** Row by row from the top, and each row from the left. */
export function inReadingOrder<Item extends Box>(items: readonly Item[]): readonly Item[] {
  const rows: { readonly until: number; readonly items: Item[] }[] = []
  for (const item of items.toSorted((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.at(-1)
    if (row !== undefined && item.y < row.until) row.items.push(item)
    else rows.push({ until: item.y + item.height / 2, items: [item] })
  }
  return rows.flatMap((row) => row.items.toSorted((a, b) => a.x - b.x))
}
export function around(boxes: readonly Box[]): Box | undefined {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const { x, y, width, height } of boxes) {
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x + width)
    bottom = Math.max(bottom, y + height)
  }
  return left > right ? undefined : { x: left, y: top, width: right - left, height: bottom - top }
}
type Drawn = Box &
  Pick<Frame, 'branches' | 'mapStyle'> & { readonly paint?: Region | null; readonly mapClip?: Region | undefined }
const everywhere: Region = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity }
/** What shows of a frame, with its title and its turn, and the branches of a mind map, which reach far out of it. */
function drawnBoxes(frame: Drawn): readonly Box[] {
  const { x, y, width, height, paint } = frame
  const own =
    paint === undefined
      ? { x, y, width, height }
      : paint && { x: paint.left, y: paint.top, width: paint.right - paint.left, height: paint.bottom - paint.top }
  const branches = frame.branches === undefined ? [] : mapDiagram(frame, everywhere).filter(({ visible }) => visible)
  return [
    ...(own === null ? [] : [own]),
    ...branches.map(({ node }) => {
      const { left, top, right, bottom } = branchBox(node)
      return { x: left, y: top, width: right - left, height: bottom - top }
    }),
  ]
}
/** All that a frame draws. One that shows nowhere still has its place. */
export function extentOf(frame: Drawn): Box {
  const { x, y, width, height } = frame
  return around(drawnBoxes(frame)) ?? { x, y, width, height }
}
/** The line itself, and its labels, which can stick out at its ends. */
const roomOf = (line: Route): readonly Box[] => [
  reachOf(line),
  ...labelsOf(line).map((label) => labelRoom(label, line.look)),
]
/** All that these frames and lines draw together, for a view or a picture of the whole of them. */
export const drawnExtent = (frames: readonly Drawn[], lines: readonly Route[] = []): Box | undefined =>
  around([...frames.flatMap(drawnBoxes), ...lines.flatMap(roomOf)])
const holds = (outer: Box, inner: Box): boolean =>
  outer.x <= inner.x &&
  outer.y <= inner.y &&
  outer.x + outer.width >= inner.x + inner.width &&
  outer.y + outer.height >= inner.y + inner.height &&
  outer.width * outer.height > inner.width * inner.height

/** Those that do not lie on another one. Goes from the left, and compares only with what reaches that far. */
function onNoOther<Item extends Box>(items: readonly Item[]): readonly Item[] {
  const lying = new Set<Item>()
  let near: readonly Item[] = []
  for (const item of items.toSorted((a, b) => a.x - b.x || b.width - a.width || b.height - a.height)) {
    near = near.filter((other) => other.x + other.width >= item.x)
    if (near.some((other) => holds(other, item))) lying.add(item)
    near = [...near, item]
  }
  return items.filter((item) => !lying.has(item))
}

/**
 * The frames to show one after another. Without a chosen order these are the sections as one reads them. A board
 * without sections shows its top-level frames, leaving out what lies on another one.
 */
export function slidesOf<Item extends Seen>(frames: readonly Item[]): readonly Item[] {
  const roots = frames.filter((frame) => frame.parent === null && frame.hidden !== true),
    chosen = roots.filter((frame) => frame.slide !== undefined)
  if (chosen.length > 0) return inReadingOrder(chosen).toSorted((a, b) => (a.slide ?? 0) - (b.slide ?? 0))
  const sections = roots.filter((frame) => frame.style?.preset === 'section')
  return inReadingOrder(onNoOther(sections.length > 0 ? sections : roots))
}
/** What appears step by step on a staged slide: each thing in it or on it, with all that it holds. */
export function partsOf<Item extends Seen>(slide: Item, frames: readonly Item[]): readonly FrameId[] {
  if (slide.staged !== true) return []
  const parts = frames.filter(
    (frame) => frame.hidden !== true && (frame.parent === slide.id || (frame.parent === null && holds(slide, frame))),
  )
  return inReadingOrder(parts).map((frame) => frame.id)
}

/** The slide that is shown, and how many of its parts. */
export interface Step {
  readonly at: number
  readonly shown: number
}
/** `parts` has the number of parts of each slide. There is no step past either end. */
export function stepOn(parts: readonly number[], { at, shown }: Step): Step | undefined {
  if (shown < (parts[at] ?? 0)) return { at, shown: shown + 1 }
  return at + 1 < parts.length ? { at: at + 1, shown: 0 } : undefined
}
export function stepBack(parts: readonly number[], { at, shown }: Step): Step | undefined {
  if (shown > 0) return { at, shown: shown - 1 }
  return at > 0 ? { at: at - 1, shown: parts[at - 1] ?? 0 } : undefined
}
