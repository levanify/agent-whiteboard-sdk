import {
  isRefusal,
  mostPrivateNotes,
  noteGrid,
  noteLetters,
  type PrivateNote,
  type Viewport,
} from '@agent-whiteboard/engine'
import { type KeyboardEvent, type PointerEvent, type ReactNode, useState, useSyncExternalStore } from 'react'
import { Icon } from '../controls/icon.tsx'
import { IconPress } from '../controls/press.tsx'
import { phrase } from '../language/phrase.ts'
import type { OwnNote } from '../private-writing.ts'
import type { Together } from '../together.ts'
import type { Command } from './frame-properties.tsx'
import { nudge, writingKey } from './keys.ts'

/**
 * While private notes are on, new notes do not go on the board, in whichever way they are made: this parts them from
 * the other edits. What only made sense with them, such as an arrow to a new note, goes too. Copies of what is on the
 * board already and templates are no secret, so they stay.
 */
export function keptPrivate(edits: readonly Command[]): {
  readonly notes: readonly OwnNote[]
  readonly others: readonly Command[]
} {
  const looks = new Set(
    edits.flatMap((edit) => (edit.edit === 'styleFrame' && edit.preset === 'note' ? [edit.id] : [])),
  )
  const secret = new Set<string>()
  const notes = edits.flatMap((edit): readonly OwnNote[] => {
    if (edit.edit === 'insertNotes') {
      const { x, y, columns = Math.ceil(Math.sqrt(edit.notes.length)) } = edit,
        step = noteGrid.side + noteGrid.gap
      return edit.notes.map((words, at) => ({
        id: `b_${crypto.randomUUID().replaceAll('-', '')}`,
        x: x + (at % columns) * step,
        y: y + Math.floor(at / columns) * step,
        words,
      }))
    }
    if (edit.edit !== 'addFrame' || edit.id === undefined || !looks.has(edit.id)) return []
    secret.add(edit.id)
    const { id, x, y, label } = edit
    return [{ id, x, y, words: label }]
  })
  const names = (edit: Command): boolean =>
    edit.edit === 'insertNotes' ||
    ('id' in edit && typeof edit.id === 'string' && secret.has(edit.id)) ||
    (edit.edit === 'connectFrames' &&
      [edit.from, edit.to].some((end) => 'id' in end && typeof end.id === 'string' && secret.has(end.id)))
  return { notes, others: edits.filter((edit) => !names(edit)) }
}

const ownOf = ({ id, x, y, words }: Extract<PrivateNote, { whose: 'mine' }>): OwnNote => ({ id, x, y, words })
const short = (words: string): string => (words.length > 200 ? `${words.slice(0, 200)}…` : words)

interface Input {
  readonly together: Together
  readonly viewport: Viewport
  readonly touches: boolean
  /** The note that is being written, as it was before. It stays open when all is revealed meanwhile. */
  readonly writing: OwnNote | undefined
  readonly write: (note: OwnNote | undefined) => void
}
/** The private notes over the board: those of this person with their words, and of the others only that they are there. */
export function PrivateNotes({ together, viewport, touches, writing, write }: Input): ReactNode {
  const { meeting, unsaved } = useSyncExternalStore(together.subscribe, together.view)
  const { round } = meeting
  const { zoom, width, height } = viewport.camera,
    side = noteGrid.side * zoom
  const placeOf = ({ x, y }: Pick<OwnNote, 'x' | 'y'>) => {
    const at = viewport.project({ space: 'world', x, y })
    return isRefusal(at) ? undefined : { left: at.x, top: at.y, width: side, height: side }
  }
  const field = writing && placeOf(writing)
  return (
    <>
      {round?.notes.map((note) => {
        const place = placeOf(note)
        if (place === undefined || note.id === writing?.id) return null
        const isOut = place.left > width || place.top > height || place.left < -side || place.top < -side
        if (note.whose === 'mine')
          return (
            <Own
              key={note.id}
              note={ownOf(note)}
              place={place}
              zoom={zoom}
              touches={touches}
              wrong={unsaved.get(note.id)}
              together={together}
              write={write}
            />
          )
        return isOut ? null : (
          <div
            key={note.id}
            role="img"
            className="ao-private"
            data-whose="theirs"
            aria-label={phrase('Private note by {byName}', { byName: note.byName })}
            style={{ ...place, fontSize: 13 * zoom }}
          >
            <Icon name="lock" />
            {note.byName}
          </div>
        )
      })}
      {writing === undefined || field === undefined ? null : (
        <Field
          key={writing.id}
          note={writing}
          place={field}
          zoom={zoom}
          touches={touches}
          together={together}
          done={(isByKey) => {
            write(undefined)
            if (isByKey) focusNote(writing.id)
          }}
        />
      )}
    </>
  )
}
/** Once it is drawn again, or the note on the board that it has become. Without a note the canvas gets the keys. */
const focusNote = (id?: string) =>
  requestAnimationFrame(() => {
    for (const place of [`[data-private="${id}"]`, `[data-frame="${id}"]`, '.ao-board-canvas']) {
      const found = document.querySelector<HTMLElement>(place)
      if (found !== null) return found.focus({ preventScroll: true })
    }
  })

interface Place {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}
interface Mine extends Pick<Input, 'together' | 'touches'> {
  readonly note: OwnNote
  readonly place: Place
  readonly zoom: number
}
interface Drag {
  readonly pointer: number
  readonly from: { readonly x: number; readonly y: number }
  readonly by: { readonly x: number; readonly y: number }
}
function Own({
  note,
  place,
  zoom,
  touches,
  wrong,
  together,
  write,
}: Mine & Pick<Input, 'write'> & { readonly wrong: string | undefined }): ReactNode {
  const [drag, setDrag] = useState<Drag>()
  const { privately } = together
  const moveBy = (x: number, y: number) => {
    privately.write({ ...note, x: note.x + x, y: note.y + y })
    privately.settle()
  }
  const remove = () => {
    privately.remove(note.id)
    privately.settle()
  }
  const isFar = drag !== undefined && Math.hypot(drag.by.x, drag.by.y) > 3
  const drop = (event: PointerEvent) => {
    if (drag?.pointer !== event.pointerId) return
    event.stopPropagation()
    if (isFar) moveBy(Math.round(drag.by.x / zoom), Math.round(drag.by.y / zoom))
    // A finger has no double-click that the board could wait for.
    else if (touches) write(note)
    setDrag(undefined)
  }
  const press = (event: KeyboardEvent) => {
    const by = event.ctrlKey || event.metaKey || event.altKey ? undefined : nudge(event)
    if (by !== undefined) moveBy(by.x, by.y)
    else if (event.key === 'Enter' || event.key === ' ') write(note)
    else if (event.key === 'Delete' || event.key === 'Backspace') {
      remove()
      focusNote()
    } else return
    event.preventDefault()
    event.stopPropagation()
  }
  return (
    <div
      className="ao-private"
      data-whose="mine"
      style={{
        ...place,
        fontSize: noteLetters(note.words) * zoom,
        ...(isFar ? { translate: `${drag.by.x}px ${drag.by.y}px` } : {}),
      }}
      // The canvas would take the focus, or start a note of its own.
      onMouseDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => {
        event.stopPropagation()
        write(note)
      }}
    >
      <button
        type="button"
        data-private={note.id}
        aria-label={
          note.words === ''
            ? phrase('Private note: empty')
            : phrase('Private note: {words}', { words: short(note.words) })
        }
        aria-description={phrase(
          'Only you see this until all notes are revealed. Enter writes, the arrows move it, Delete takes it away',
        )}
        onKeyDown={press}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return
          event.stopPropagation()
          event.currentTarget.setPointerCapture(event.pointerId)
          setDrag({ pointer: event.pointerId, from: { x: event.clientX, y: event.clientY }, by: { x: 0, y: 0 } })
        }}
        onPointerMove={(event) => {
          if (drag?.pointer !== event.pointerId) return
          event.stopPropagation()
          setDrag({ ...drag, by: { x: event.clientX - drag.from.x, y: event.clientY - drag.from.y } })
        }}
        onPointerUp={drop}
        onPointerCancel={() => setDrag(undefined)}
      >
        {note.words}
      </button>
      <span className="ao-private-mark" data-wrong={wrong === undefined ? undefined : 'yes'}>
        <Icon name={wrong === undefined ? 'lock' : 'warning'} />
        {wrong === undefined ? phrase('Only you') : phrase('Not saved. {wrong}', { wrong })}
      </span>
      <IconPress icon="close" says={phrase('Delete this private note')} onPress={remove} />
    </div>
  )
}

/** Enter and Escape keep it, Shift and Enter starts a line, as on a note of the board. */
function Field({
  note,
  place,
  zoom,
  touches,
  together,
  done,
}: Mine & { readonly done: (isByKey: boolean) => void }): ReactNode {
  const { privately } = together
  const [ends] = useState(() => {
    let isOver = false
    // Taking the field away takes the focus from it as well, and that is not another end.
    return () => {
      const isFirst = !isOver
      isOver = true
      return isFirst
    }
  })
  const [fill] = useState(() => (box: HTMLTextAreaElement | null) => {
    if (box === null) return
    box.focus({ preventScroll: true })
    box.setSelectionRange(box.value.length, box.value.length)
  })
  const keep = (words: string, isByKey = false) => {
    if (!ends()) return
    if (words.trim() === '') privately.remove(note.id)
    else privately.write({ ...note, words })
    privately.settle()
    done(isByKey)
  }
  return (
    <textarea
      ref={fill}
      className="ao-private-field"
      aria-label={phrase('Private note')}
      aria-description={phrase('Only you see this until all notes are revealed')}
      placeholder={phrase('Only you see this')}
      maxLength={mostPrivateNotes.letters}
      defaultValue={note.words}
      style={{ ...place, fontSize: Math.max(touches ? 16 : 11, noteLetters(note.words) * zoom) }}
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onChange={(event) => {
        // Once all is revealed, everybody would read along.
        if (together.view().meeting.round !== null) privately.write({ ...note, words: event.currentTarget.value })
      }}
      onBlur={(event) => keep(event.currentTarget.value)}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.nativeEvent.isComposing) return
        if (writingKey(event, { isCode: false, touches }) !== 'keep') return
        event.preventDefault()
        keep(event.currentTarget.value, true)
      }}
    />
  )
}
