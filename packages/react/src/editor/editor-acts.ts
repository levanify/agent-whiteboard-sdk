import { type BoardReader, type Connector, type FileHost, noteGrid, noteLetters, scene } from '@agent-whiteboard/engine'
import type { OwnNote } from '../private-writing.ts'
import type { Together } from '../together.ts'
import { growing } from './along.ts'
import { deleting } from './changes.ts'
import { type Box, type Chosen, nothing, type Picked, type Point } from './chosen.ts'
import type { focusing } from './editor-commands.ts'
import type { Message } from './editor-update.ts'
import type { Command, Controls, WorldFrame } from './frame-properties.tsx'
import { cropping } from './picture-steps.ts'
import { placing } from './placing.ts'
import { type Kind, nameOf, roomFor, type Side } from './steps.ts'
import { cellBox, type Range } from './table-range.ts'
import type { Made } from './work-actions.ts'

const alone = new Set<Kind>(['table', 'schedule', 'mindMap', 'chart', 'kanban', 'swimlanes', 'swimlanesDown'])
interface Ground extends Controls {
  readonly host: FileHost<BoardReader>
  readonly together: Together | undefined
  readonly frames: readonly WorldFrame[]
  readonly byId: ReadonlyMap<string, WorldFrame>
  readonly blocked: ReadonlySet<string>
  readonly revision: number
  /** What is chosen and still there. */
  readonly chosen: Chosen
  readonly touches: boolean
  readonly isPhone: boolean
  /** The middle of a frame, or the place of the label of a line. */
  readonly placeOf: (id: string) => Point | undefined
  readonly focus: ReturnType<typeof focusing>
  readonly dispatch: (message: Message) => void
}
/** Steps of a person that change the board, or read it, and tell the model of the editor what came of them. */
export function useActing(ground: Ground) {
  'use memo'
  const { host, together, frames, byId, blocked, chosen, touches, isPhone, focus, dispatch, can, send } = ground
  const choose = (next: Chosen) => dispatch({ _tag: 'Chose', next, was: chosen }),
    select = (id: string | undefined) => choose(id === undefined ? nothing : new Set([id])),
    showProperties = () => dispatch({ _tag: 'TabShown', tab: 'properties' })
  const startWriting = (id: string, made?: WorldFrame) => {
    const frame = touches ? (made ?? scene(host.view().reader).find((one) => one.id === id)) : undefined
    dispatch({ _tag: 'WritingBegan', id, frame, isPhone })
  }
  const write = (id: string) => {
    select(id)
    startWriting(id)
  }
  /** Puts something new in a box on the board, and goes on with it. */
  const place = (kind: Kind, box: Box): boolean => {
    const { theme } = host.view().reader,
      draft = placing(kind, box, { frames, blocked, theme }),
      { id, edits } = draft
    if (kind === 'text') {
      choose(nothing)
      dispatch({ _tag: 'DraftBegan', draft })
      startWriting(id, draft.frame)
      return true
    }
    if (!send(edits, `Add ${nameOf(kind).toLowerCase()}`)) return false
    select(id)
    showProperties()
    if (alone.has(kind)) focus.onAdded(new Set([id]))
    else startWriting(id)
    return true
  }
  const placeWithTool = (kind: Kind, box: Box) => {
    if (place(kind, box)) dispatch({ _tag: 'ToolUsed' })
  }
  const goTo = (thing: WorldFrame | Connector) => {
    const isLine = 'from' in thing,
      at = isLine ? ground.placeOf(thing.id) : undefined
    select(thing.id)
    if (!isLine) dispatch({ _tag: 'Revealed', box: thing })
    else if (at !== undefined) dispatch({ _tag: 'Revealed', box: { ...at, width: 0, height: 0 } })
    focus.on(`[data-${isLine ? 'line' : 'frame'}="${thing.id}"]`)
  }
  const made: Made = (id, box) => {
    select(id)
    showProperties()
    dispatch({ _tag: 'ShownWhole', box })
    focus.onAdded(new Set([id]))
  }
  return {
    choose,
    select,
    startWriting,
    write,
    place,
    placeWithTool,
    goTo,
    made,
    /** Puts it in the middle, or beside what is there already. */
    add: (kind: Kind, center: Point) => {
      const { side } = noteGrid,
        hidden = together?.view().meeting.round?.notes ?? [],
        taken = [...frames, ...hidden.map(({ x, y }) => ({ x, y, width: side, height: side }))]
      const box = roomFor(kind, center, taken)
      // With a finger, writing looks for its own place from where the board is now.
      if (!touches || alone.has(kind)) dispatch({ _tag: 'ShownWhole', box })
      placeWithTool(kind, box)
    },
    startCrop: (id: string) => {
      const frame = byId.get(id)
      if (frame?.artwork?.kind !== 'picture' || frame.locked || blocked.has(id) || !can('setPicture')) return
      select(id)
      dispatch({ _tag: 'Cropped', crop: cropping(id, frame.artwork) })
    },
    /** `isIn` is whether cells of the table were chosen before. */
    pickCells: (frame: WorldFrame, range: Range | undefined, isIn: boolean) => {
      const box =
        range === undefined || isIn || frame.matrix === undefined ? undefined : cellBox(frame.matrix, range.at)
      dispatch({
        _tag: 'CellsPicked',
        cells: range && { table: frame.id, range },
        box: box && { ...box, x: frame.x + box.x, y: frame.y + box.y },
      })
    },
    grow: (from: WorldFrame, side: Side) => {
      const { id, edits } = growing(from, side, frames)
      if (!send(edits, 'Add a connected frame', ground.revision)) return
      const added = scene(host.view().reader).find((frame) => frame.id === id)
      if (added !== undefined) goTo(added)
    },
    remove: ({ roots }: Pick<Picked, 'roots'>, lines: readonly Connector[], isFrame: boolean) => {
      const edits: readonly Command[] = deleting(host.view().reader, roots, lines, chosen),
        says = !isFrame ? 'Delete connector' : chosen.size === 1 ? 'Delete frame' : `Delete ${chosen.size} things`
      if (edits.length > 0 && send(edits, says)) choose(nothing)
    },
  }
}
/** Writes a private note on the board, or none any more. */
export const secretly =
  (dispatch: (message: Message) => void, isPhone: boolean) =>
  (note: OwnNote | undefined): void =>
    dispatch({
      _tag: 'SecretWritten',
      note,
      side: noteGrid.side,
      letters: note === undefined ? 0 : noteLetters(note.words),
      isPhone,
    })
