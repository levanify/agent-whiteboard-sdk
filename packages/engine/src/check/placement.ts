import { around, holds, moved } from '../layout/free-place.ts'
import type { Placed, PlacedBoard } from '../layout/placed-board.ts'
import { faceBounds } from '../model/face.ts'
import { isSeated } from '../model/kanban.ts'
import type { Region } from '../model/viewport.ts'
import type { Finding } from './finding.ts'

const edge = 20

/** Frames that stick out of the frame they are in. */
export function outside(view: PlacedBoard): Finding[] {
  const findings: Finding[] = []
  for (const seen of [...view.frames, ...view.unseen]) {
    const parent = seen.parent === null ? undefined : view.frame(seen.parent)
    const item = view.state.frames.get(seen.id)
    if (item === undefined || parent === undefined || seen.artwork?.kind === 'ink') continue
    const box = faceBounds(item, seen.x, seen.y),
      room = { left: parent.x, top: parent.y, right: parent.x + parent.width, bottom: parent.y + parent.height }
    if (holds(room, box)) continue
    const isGone = seen.paint === null
    // A frame whose parent cannot be seen itself is named once, with that parent.
    if (isGone && parent.paint === null) continue
    const fix = isSeated(view.state, seen)
      ? view.tidy(seen)
      : view.mayChange(seen)
        ? inward(view, seen, box, room)
        : undefined
    findings.push({
      fault: 'outside',
      ids: [seen.id, parent.id],
      says: isGone
        ? `${view.name(seen)} cannot be seen, because it lies outside its parent ${view.name(parent)}`
        : `${view.name(seen)} sticks out of its parent ${view.name(parent)}${parent.clip ? ', which cuts it off' : ''}`,
      ...(fix === undefined ? {} : { fix: [fix] }),
    })
  }
  return findings
}
function inward(view: PlacedBoard, item: Omit<Placed, 'paint' | 'order'>, box: Region, room: Region) {
  const width = box.right - box.left,
    height = box.bottom - box.top,
    [across, down] = [room.right - room.left - width, room.bottom - room.top - height]
  if (across < 0 || down < 0) return undefined
  const within = (at: number, from: number, free: number) => {
    const pad = Math.min(edge, free / 2)
    return Math.min(Math.max(at, from + pad), from + free - pad)
  }
  const x = Math.round(within(box.left, room.left, across) - box.left),
    y = Math.round(within(box.top, room.top, down) - box.top)
  const frame = { ...item, paint: moved(box, x, y), order: 0 },
    standing = { ...frame, x: frame.x + x, y: frame.y + y }
  if (view.inTheWay(frame, frame.paint, room).length > 0) return view.moveClear(standing)
  view.give(frame, frame.paint)
  return { edit: 'moveFrame', id: item.id, x: standing.x, y: standing.y }
}

const farOff = 4_000
/** A few frames so far from all others that nobody finds them. */
export function stranded(view: PlacedBoard): Finding[] {
  const roots = view.frames.filter((frame) => frame.parent === null)
  if (roots.length < 3) return []
  const away = new Map<Placed, number>()
  for (const [start, end] of [
    ['left', 'right'],
    ['top', 'bottom'],
  ] as const) {
    const groups: { frames: Placed[]; from: number; to: number }[] = []
    for (const frame of roots.toSorted((a, b) => a.paint[start] - b.paint[start])) {
      const last = groups.at(-1)
      if (last === undefined || frame.paint[start] - last.to > farOff)
        groups.push({ frames: [frame], from: frame.paint[start], to: frame.paint[end] })
      else {
        last.frames.push(frame)
        last.to = Math.max(last.to, frame.paint[end])
      }
    }
    const main = groups.reduce<(typeof groups)[number] | undefined>(
      (most, group) => (most === undefined || group.frames.length > most.frames.length ? group : most),
      undefined,
    )
    if (main === undefined) continue
    for (const group of groups) {
      const distance = Math.max(group.from - main.to, main.from - group.to)
      if (group === main || group.frames.length > roots.length / 10 + 1 || group.frames.length * 2 > main.frames.length)
        continue
      if (distance > (main.to - main.from) / 2)
        for (const frame of group.frames) away.set(frame, Math.max(away.get(frame) ?? 0, distance))
    }
  }
  if (away.size === 0) return []
  const rest = around(roots.filter((frame) => !away.has(frame)).map(({ paint }) => paint))
  return [...away].map(([frame, distance]) => {
    const { left, right, top, bottom } = frame.paint
    // It comes to the nearest edge of the others.
    const x = left > rest.right ? rest.right + 80 - left : right < rest.left ? rest.left - 80 - right : 0,
      y = top > rest.bottom ? rest.bottom + 80 - top : bottom < rest.top ? rest.top - 80 - bottom : 0
    const near = { ...frame, paint: moved(frame.paint, x, y), x: Math.round(frame.x + x), y: Math.round(frame.y + y) },
      fix = view.isGiven(frame.id) ? undefined : view.moveClear(near)
    return {
      fault: 'stranded' as const,
      ids: [frame.id],
      says: `${view.name(frame)} is ${Math.round(distance)} units away from everything else, where people will not find it`,
      ...(fix === undefined ? {} : { fix: [fix] }),
    }
  })
}
