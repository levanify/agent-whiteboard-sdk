import { type BoardReader, boards, extentOf, isRefusal, scene, type Theme, wordsOf } from '@agent-whiteboard/engine'
import type { Ready } from './aiming.ts'
import { deleting } from './changes.ts'
import { type Box, groupMates, holds, meet, type Point } from './chosen.ts'
import { dropping } from './dropping.ts'
import type { Command, WorldFrame } from './frame-properties.tsx'
import type { Size } from './sight.ts'
import { type Guide, type Rules, snapCorner, snapMove } from './snapping.ts'
import { type Kind, leastSize, made, usualSize } from './steps.ts'

/** A click, or a drag with a place where it began. */
interface Stroke {
  readonly from: Point | undefined
  readonly to: Point
  readonly isEven: boolean
  readonly fromMiddle: boolean
}
/** The box that a drag draws from one place to another. */
export function drawnBox(
  from: Point,
  to: Point,
  { isEven, fromMiddle }: Omit<Stroke, 'from' | 'to'>,
  least: Size = { width: 16, height: 16 },
): Box {
  const across = to.x - from.x,
    down = to.y - from.y,
    longer = Math.max(Math.abs(across), Math.abs(down)),
    times = fromMiddle ? 2 : 1
  const width = Math.max(least.width, Math.round((isEven ? longer : Math.abs(across)) * times)),
    height = Math.max(least.height, Math.round((isEven ? longer : Math.abs(down)) * times))
  const start = (at: number, way: number, size: number) =>
    Math.round(fromMiddle ? at - size / 2 : way < 0 ? at - size : at)
  return { x: start(from.x, across, width), y: start(from.y, down, height), width, height }
}
/** A kanban is as large as its columns, and what is ready has its size. */
export const isSizable = (kind: Kind | Ready): kind is Kind => typeof kind === 'string' && kind !== 'kanban'

export interface Aimed {
  readonly box: Box
  readonly guides: readonly Guide[]
}
/** Where something new would stand, lined up with what is around it if there are rules for that. */
export function aimed(kind: Kind | Ready, { from, to, ...how }: Stroke, rules: Rules | undefined): Aimed {
  const usual = typeof kind === 'string' ? usualSize(kind) : kind.size
  if (from === undefined || !isSizable(kind)) {
    const box = { x: Math.round(to.x - usual.width / 2), y: Math.round(to.y - usual.height / 2), ...usual },
      by = rules === undefined ? { x: 0, y: 0, guides: [] } : snapMove(box, ['x', 'y'], rules)
    return { box: { ...box, x: box.x + by.x, y: box.y + by.y }, guides: by.guides }
  }
  // With equal sides only one of them could line up.
  const by = rules === undefined || how.isEven ? { x: 0, y: 0, guides: [] } : snapCorner(to, rules),
    box = drawnBox(from, { x: to.x + by.x, y: to.y + by.y }, how, leastSize(kind))
  const most = kind === 'text' || kind === 'taskCard' ? usual.height : 0
  return { box: { ...box, height: Math.max(box.height, most) }, guides: by.guides }
}

interface Ground {
  readonly frames: readonly WorldFrame[]
  readonly blocked: ReadonlySet<string>
  readonly theme?: Theme | undefined
}
export interface Placing {
  readonly id: string
  readonly edits: readonly Command[]
  /** The new frame, before the board has it. */
  readonly frame: WorldFrame
  /** What would hold it, or the line between the cards where it would go. */
  readonly mark: Box | undefined
}
/** What the edits make, on a board that nobody sees. */
function tried(edits: readonly Command[], id: string): WorldFrame {
  let count = 0
  const trial = boards.create('', {
    context: () => ({
      ids: { next: () => String(++count) },
      author: 'u_trial',
      now: new Date().toISOString(),
      upload: () => undefined,
    }),
  })
  const done = trial.edit([...edits]),
    frame = scene(trial.reader).find((one) => one.id === id)
  if (isRefusal(done)) throw new Error(done.message)
  if (frame === undefined) throw new Error(`Nothing was made for ${id}`)
  return frame
}
/** Something new in a box on the board, in the section, lane or column that it stands in, as one step. */
export function placing(kind: Kind, box: Box, { frames, blocked, theme }: Ground): Placing {
  const { id, edits } = made(kind, box, theme),
    frame = tried(edits, id),
    { mark, edits: into } = dropping([...frames, frame], blocked, [{ id, x: frame.x, y: frame.y }])
  const first = into.find((edit) => edit.edit === 'reparentFrame'),
    parent = first?.edit === 'reparentFrame' ? first.parent : null
  return {
    id,
    frame,
    mark,
    edits: [...edits, ...into, ...(kind === 'section' ? around(id, box, parent, { frames, blocked }) : [])],
  }
}
/** A new section goes behind what is there, and takes in what lies wholly in it. */
function around(id: string, box: Box, parent: string | null, { frames, blocked }: Ground): readonly Command[] {
  const here = frames.filter((frame) => frame.parent === parent),
    isFixed = (frame: WorldFrame) => frame.locked || blocked.has(frame.id),
    isInside = (frame: WorldFrame) => holds(box, extentOf(frame)) && !isFixed(frame)
  const lowest = here.find((frame) => meet(box, extentOf(frame)) && !isFixed(frame))
  const inside = here.filter((frame) => {
    const mates = groupMates(frame, frames)
    return isInside(frame) && here.every((other) => !mates.includes(other.id) || isInside(other))
  })
  return [
    ...(lowest === undefined
      ? []
      : [{ edit: 'stackFrame' as const, id, relativeTo: lowest.id, position: 'below' as const }]),
    ...inside.map((frame) => ({ edit: 'reparentFrame' as const, id: frame.id, parent: id })),
  ]
}

const wordsAfter = (edit: Command | undefined): string | undefined =>
  edit?.edit === 'renameFrame' ? edit.label : edit?.edit === 'writeFrame' ? wordsOf(edit.runs) : undefined
/** A new text goes on the board only with words on it. */
export const givesWords = (edit: Command | undefined): edit is Command => (wordsAfter(edit) ?? '').trim() !== ''
/** What writing on a frame leads to. A text that is left without words goes away, and everything else stays. */
export function afterWriting(frame: WorldFrame, edit: Command | undefined, reader: BoardReader): readonly Command[] {
  if (frame.style?.preset === 'text' && (wordsAfter(edit) ?? frame.label).trim() === '')
    return deleting(reader, [frame], [], new Set([frame.id]))
  return edit === undefined ? [] : [edit]
}
