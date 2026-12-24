import { isRefusal, mostNotes, noteGrid, type Viewport } from '@agent-whiteboard/engine'
import { type ReactNode, useState } from 'react'
import { Press } from '../controls/press.tsx'
import { phrase } from '../language/phrase.ts'
import type { Box, Point } from './chosen.ts'
import type { Command, Controls, WorldFrame } from './frame-properties.tsx'
import { freePlace } from './steps.ts'

/** One note for each line, without the sign that a list starts its lines with. */
export const notesFrom = (text: string): readonly string[] =>
  text
    .split(/\r\n?|\n/)
    .map((line) => line.replace(/^\s*(?:(?:[-*•–]|\d{1,4}[.)])\s+)?/, '').trim())
    .filter((line) => line !== '')

/** Notes in rows from a corner on, or beside what is there already, and the box around all of them. */
function noteRows(
  notes: readonly string[],
  corner: (size: Pick<Box, 'width' | 'height'>) => Point,
  taken: readonly Box[],
) {
  const step = noteGrid.side + noteGrid.gap,
    columns = Math.ceil(Math.sqrt(notes.length)),
    size = {
      width: columns * step - noteGrid.gap,
      height: Math.ceil(notes.length / columns) * step - noteGrid.gap,
    },
    at = freePlace({ ...corner(size), ...size }, taken)
  return { box: { ...at, ...size }, edit: { edit: 'insertNotes', notes: [...notes], columns, ...at } satisfies Command }
}
/** A note with a text of several lines as one note for each of them. Nothing if that is not possible. */
export function splitNote(
  { id, label, x, y }: Pick<WorldFrame, 'id' | 'label' | 'x' | 'y'>,
  frames: readonly (Box & { readonly id: string })[],
) {
  const notes = notesFrom(label)
  if (notes.length < 2 || notes.length > mostNotes) return undefined
  const { box, edit } = noteRows(
    notes,
    () => ({ x, y }),
    frames.filter((frame) => frame.id !== id),
  )
  return { box, count: notes.length, edits: [{ edit: 'deleteFrame', id }, edit] satisfies readonly Command[] }
}

interface Offer extends Pick<Controls, 'can'> {
  /** The note that was just pasted. */
  readonly frame: WorldFrame
  readonly frames: readonly WorldFrame[]
  readonly viewport: Viewport
  readonly split: (step: NonNullable<ReturnType<typeof splitNote>>) => void
}
/** Several lines come as one note. If they were a list, one press makes a note of each line. */
export function SplitOffer({ frame, frames, viewport, can, split }: Offer): ReactNode {
  const step = splitNote(frame, frames),
    at = viewport.project({ space: 'world', x: frame.x + frame.width / 2, y: frame.y + frame.height })
  if (step === undefined || isRefusal(at) || !can('insertNotes')) return null
  return (
    <button
      type="button"
      className="ao-press ao-board-offer"
      style={{ left: at.x, top: at.y + 36 }}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onClick={() => split(step)}
    >
      {phrase('Make {count} notes, one for each line', { count: step.count })}
    </button>
  )
}

interface Input extends Controls {
  readonly center: { readonly x: number; readonly y: number }
  readonly frames: readonly Box[]
  /** Moves the board so that a box is in the middle. */
  readonly look: (box: Box) => void
  readonly close: () => void
}
export function AddNotes({ center, frames, look, send, close }: Input): ReactNode {
  const [text, setText] = useState('')
  const notes = notesFrom(text),
    isTooMany = notes.length > mostNotes
  return (
    <form
      className="ao-board-float ao-board-notes"
      aria-label={phrase('Notes from a list')}
      onSubmit={(event) => {
        event.preventDefault()
        const { box, edit } = noteRows(
          notes,
          ({ width, height }) => ({ x: Math.round(center.x - width / 2), y: Math.round(center.y - height / 2) }),
          frames,
        )
        if (!send([edit], `Add ${notes.length} notes`)) return
        look(box)
        close()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') close()
      }}
    >
      <textarea
        autoFocus
        className="ao-input"
        rows={6}
        aria-label={phrase('One note on each line')}
        placeholder={phrase('One note on each line')}
        value={text}
        onChange={(event) => setText(event.currentTarget.value)}
      />
      <button type="submit" className="ao-press" data-look="main" disabled={notes.length === 0 || isTooMany}>
        {notes.length < 2 ? phrase('Add') : phrase('Add {notes} notes', { notes: notes.length })}
      </button>
      <Press says={phrase('Cancel')} onPress={close} />
      {isTooMany ? (
        <span className="ao-wrong">{phrase('Add at most {mostNotes} notes at a time', { mostNotes })}</span>
      ) : null}
    </form>
  )
}
