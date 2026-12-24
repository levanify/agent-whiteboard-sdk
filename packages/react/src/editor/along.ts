import { type Connector, framesOf } from '@agent-whiteboard/engine'
import { type Box, meet, type Point } from './chosen.ts'
import type { Command, WorldFrame } from './frame-properties.tsx'
import { beside, connecting, type Side } from './steps.ts'

/** How far ahead of one frame another one is, and how far off to the side. Nothing if it is behind. */
function wayTo(from: Box, to: Box, side: Side) {
  const across = to.x + to.width / 2 - from.x - from.width / 2,
    down = to.y + to.height / 2 - from.y - from.height / 2
  const isAcross = side === 'left' || side === 'right',
    ahead = (isAcross ? across : down) * (side === 'left' || side === 'top' ? -1 : 1)
  return ahead > 0 ? { ahead, aside: Math.abs(isAcross ? down : across) } : undefined
}
/**
 * The frame that a line leads to on one side. Without one straight that way, the frame there that is connected to the
 * same frame, so that one can go from branch to branch.
 */
export function walked(
  from: WorldFrame,
  side: Side,
  frames: readonly WorldFrame[],
  edges: readonly Connector[],
): WorldFrame | undefined {
  const next = new Map<string, Set<string>>()
  for (const edge of edges) {
    const [a, b] = framesOf(edge)
    if (a === undefined || b === undefined) continue
    next.set(a, (next.get(a) ?? new Set()).add(b))
    next.set(b, (next.get(b) ?? new Set()).add(a))
  }
  const nearest = (ids: ReadonlySet<string>, isStraight: boolean) =>
    frames
      .filter((frame) => frame.id !== from.id && ids.has(frame.id))
      .flatMap((frame) => {
        const way = wayTo(from, frame, side)
        if (way === undefined || (isStraight && way.aside > way.ahead)) return []
        return [{ frame, far: way.ahead + 2 * way.aside }]
      })
      .sort((a, b) => a.far - b.far)[0]?.frame
  const near = next.get(from.id) ?? new Set<string>(),
    beyond = new Set([...near].flatMap((id) => [...(next.get(id) ?? [])]))
  return nearest(near, true) ?? nearest(beyond, true) ?? nearest(near, false)
}
/** The frame at that end of a line which lies further to one side. */
export function endOf(edge: Connector, side: Side, frames: readonly WorldFrame[]): WorldFrame | undefined {
  const ids: readonly string[] = framesOf(edge),
    [a, b] = frames.filter((frame) => ids.includes(frame.id))
  if (a === undefined || b === undefined) return a
  return wayTo(a, b, side) !== undefined ? b : wayTo(b, a, side) !== undefined ? a : undefined
}

/** A new frame like this one with an arrow to it, on the first free place on one side. It stays in the same parent if it fits. */
export function growing(
  from: WorldFrame,
  side: Side,
  frames: readonly WorldFrame[],
): { readonly id: string; readonly edits: readonly Command[] } {
  const { width, height } = from,
    byId = new Map<string, WorldFrame>(frames.map((frame) => [frame.id, frame])),
    around = new Set<string>()
  for (let id = from.parent; id !== null && !around.has(id); id = byId.get(id)?.parent ?? null) around.add(id)
  const taken = frames.filter((frame) => !around.has(frame.id)),
    middle = beside(from, side),
    gap = 40
  const boxAt = ({ x, y }: Point): Box => ({ x: x - width / 2, y: y - height / 2, width, height })
  // In the middle first, then one place after another to both sides of it.
  let at = middle
  for (let turn = 1; taken.some((frame) => meet(frame, boxAt(at))); turn++) {
    const steps = Math.ceil(turn / 2) * (turn % 2 === 1 ? 1 : -1)
    at =
      side === 'left' || side === 'right'
        ? { x: middle.x, y: middle.y + steps * (height + gap) }
        : { x: middle.x + steps * (width + gap), y: middle.y }
  }
  const { id, edits } = connecting(from, side, undefined, at),
    parent = byId.get(from.parent ?? ''),
    { x, y } = boxAt(at)
  const fits =
    parent !== undefined &&
    x >= parent.x &&
    y >= parent.y &&
    x + width <= parent.x + parent.width &&
    y + height <= parent.y + parent.height
  return { id, edits: fits ? [...edits, { edit: 'reparentFrame', id, parent: parent.id }] : edits }
}
