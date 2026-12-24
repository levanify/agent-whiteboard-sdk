import { cosine, sine } from '../drawing/layout/turning.ts'
import { areaOf, holds, meet } from '../layout/free-place.ts'
import { branchBox, mapNodes } from '../layout/mind-map.ts'
import { type Placed, type PlacedBoard, seeThrough } from '../layout/placed-board.ts'
import { titleHeight } from '../model/shape.ts'
import type { Region } from '../model/viewport.ts'
import type { Finding } from './finding.ts'

/** Edges that touch or cross by less are drawn that way on purpose. */
const least = 4
/** Nobody works through more at once, and each fix has to look for a free place. */
const mostFindings = 300

interface Point {
  readonly x: number
  readonly y: number
}
/** The outline of a shape as a polygon without dents, from its middle. Most shapes fill their box. */
function outlineOf({ style, width, height }: Placed): readonly Point[] {
  const w = width / 2,
    h = height / 2
  switch (style?.preset) {
    case 'diamond':
      return [
        { x: 0, y: -h },
        { x: w, y: 0 },
        { x: 0, y: h },
        { x: -w, y: 0 },
      ]
    case 'ellipse':
    case 'or':
    case 'summing':
      return Array.from({ length: 16 }, (_, i) => ({ x: w * cosine(i * 22.5), y: h * sine(i * 22.5) }))
    default: {
      const top = -h - titleHeight({ style })
      return [
        { x: -w, y: top },
        { x: w, y: top },
        { x: w, y: h },
        { x: -w, y: h },
      ]
    }
  }
}
function cornersOf(frame: Placed): readonly Point[] {
  const { x, y, style } = frame,
    w = frame.width / 2,
    h = frame.height / 2,
    corners = outlineOf(frame),
    degrees = style?.degrees ?? 0
  const c = cosine(degrees),
    s = sine(degrees)
  return corners.map((p) => ({ x: x + w + p.x * c - p.y * s, y: y + h + p.x * s + p.y * c }))
}
/** How deep two drawn shapes reach into each other, by separating axes. */
function depth(a: Placed, b: Placed): number {
  const shapes = [cornersOf(a), cornersOf(b)]
  let least = Infinity
  for (const shape of shapes)
    for (const [i, from] of shape.entries()) {
      const to = shape[(i + 1) % shape.length]
      if (to === undefined) continue
      const long = Math.hypot(to.x - from.x, to.y - from.y),
        across = { x: (from.y - to.y) / long, y: (to.x - from.x) / long }
      const [one, two] = shapes.map((points) => {
        const along = points.map((p) => p.x * across.x + p.y * across.y)
        return { from: Math.min(...along), to: Math.max(...along) }
      })
      if (one !== undefined && two !== undefined)
        least = Math.min(least, Math.min(one.to, two.to) - Math.max(one.from, two.from))
    }
  return least
}
const shared = (a: Region, b: Region): number =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
/** People stick notes, words and pictures on the corner of things. Only much of it is a mistake. */
const sticks = ({ style, artwork }: Placed): boolean =>
  style?.preset === 'note' || style?.preset === 'text' || artwork !== undefined

/** The boxes of a sequence diagram go around some messages, across the lines that these are between. */
const isAcrossLifelines = (box: Placed, participant: Placed): boolean =>
  participant.entity === 'sequence' && box.entity === undefined && seeThrough(box)

/** Frames that cover each other although neither lies on the other. */
export function overlaps(view: PlacedBoard): Finding[] {
  const findings: Finding[] = [],
    known = new Set<string>()
  const isKnown = (a: Placed, b: Placed) =>
    [a.id, ...view.above(a)].some((x) => [b.id, ...view.above(b)].some((y) => known.has(`${x} ${y}`)))
  const note = (a: Placed, b: Placed) => known.add(`${a.id} ${b.id}`).add(`${b.id} ${a.id}`)
  for (const upper of view.frames) {
    if (findings.length >= mostFindings) break
    if (view.isInk(upper)) continue
    const covered: Placed[] = []
    for (const lower of view.at(upper.paint)) {
      if (findings.length >= mostFindings) break
      if (lower.order >= upper.order || view.isInk(lower) || !meet(upper.paint, lower.paint, least)) continue
      if (isAcrossLifelines(upper, lower) || isAcrossLifelines(lower, upper)) continue
      if (view.liesOn(upper, lower) || view.isFamily(upper, lower) || isKnown(upper, lower)) continue
      if (depth(upper, lower) <= least) continue
      const sizes = [areaOf(upper.paint), areaOf(lower.paint)],
        share = shared(upper.paint, lower.paint) / Math.min(...sizes)
      if ((sticks(upper) || sticks(lower)) && share < 0.25) continue
      const isAround = holds(upper.paint, lower.paint) && (sizes[1] ?? 0) <= 0.7 * (sizes[0] ?? 0)
      // A line around some frames, drawn after them.
      if (isAround && seeThrough(upper)) continue
      note(upper, lower)
      if (isAround) {
        covered.push(lower)
        continue
      }
      const smaller = (sizes[0] ?? 0) <= (sizes[1] ?? 0) ? [upper, lower] : [lower, upper]
      const mover = smaller.find((frame) => view.isGiven(frame.id)) ?? smaller.find((frame) => view.mayMove(frame)),
        fix = mover === undefined ? view.tidy(upper) : view.moveClear(mover)
      findings.push({
        fault: 'overlap',
        ids: [upper.id, lower.id],
        says: `${view.name(upper)} covers part of ${view.name(lower)}`,
        ...(fix === undefined ? {} : { fix: [fix] }),
      })
    }
    const [lowest] = covered
    if (lowest !== undefined) findings.push(behind(view, upper, lowest, covered))
  }
  return [...findings, ...underBranches(view)]
}
function behind(view: PlacedBoard, upper: Placed, lowest: Placed, covered: readonly Placed[]): Finding {
  const between = view
    .at(upper.paint)
    .some((frame) => frame.order > lowest.order && frame.order < upper.order && view.liesOn(upper, frame))
  const canLower =
    !between && upper.parent === lowest.parent && !lowest.locked && view.mayMove(upper) && view.mayMove(lowest)
  return {
    fault: 'covered',
    ids: [upper.id, ...covered.map(({ id }) => id)],
    says: `${view.names(covered)} cannot be seen behind ${view.name(upper)}`,
    ...(canLower ? { fix: [{ edit: 'stackFrame', id: upper.id, relativeTo: lowest.id, position: 'below' }] } : {}),
  }
}
/** A mind map grows out of its frame and can run over what stands there. */
function underBranches(view: PlacedBoard): Finding[] {
  return view.frames.flatMap((map) => {
    if (map.branches === undefined) return []
    const met = new Set<Placed>()
    for (const node of mapNodes(map).map(branchBox)) {
      for (const other of view.at(node))
        if (
          other !== map &&
          !view.isInk(other) &&
          !view.isFamily(map, other) &&
          !holds(other.paint, node) &&
          meet(node, other.paint, least)
        )
          met.add(other)
    }
    return met.size === 0
      ? []
      : [
          {
            fault: 'overlap' as const,
            ids: [map.id, ...[...met].map(({ id }) => id)],
            says: `The branches of ${view.name(map)} run over ${view.names([...met])}`,
          },
        ]
  })
}
