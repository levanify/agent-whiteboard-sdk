import { type BoardReader, contentMarks, type FileHost, type FontBook, type Viewport } from '@agent-whiteboard/engine'
import { type ReactNode, useState } from 'react'
import type { Message } from './editor-update.ts'
import { EditFormula } from './formula.tsx'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import { afterWriting, givesWords, type Placing } from './placing.ts'
import { LabelField } from './selection.tsx'
import { WritingField } from './writing.tsx'

/** The frame that is written on. Somebody else can delete it, and then it is how it was last. */
export function useWritten(there: WorldFrame | undefined, writing: string | undefined): WorldFrame | undefined {
  const [last, setLast] = useState<WorldFrame>()
  if (there !== undefined && there !== last) setLast(there)
  return there ?? (writing !== undefined && last?.id === writing ? last : undefined)
}
interface Input extends Controls {
  readonly frame: WorldFrame
  /** Somebody else deleted it. The words of whoever is writing stay, and they decide. */
  readonly isGone: boolean
  readonly isOnPaper: boolean
  readonly draft: Placing | undefined
  readonly host: FileHost<BoardReader>
  readonly fonts: FontBook
  readonly viewport: Viewport
  readonly touches: boolean
  readonly dispatch: (message: Message) => void
  readonly select: (id: string) => void
  readonly focusCanvas: () => void
}
/** The field over what is written on. */
export function WrittenOn(props: Input): ReactNode {
  const { frame, isGone, isOnPaper, draft, host, fonts, viewport, touches, can, send, dispatch, select } = props
  const ended = () => dispatch({ _tag: 'WritingEnded', id: frame.id })
  const shared = {
    ...{ frame, isGone, isOnPaper, viewport, mayWrite: can('renameFrame') },
    issue: (says: string | undefined) => dispatch({ _tag: 'Refused', says }),
  }
  if (frame.formula !== undefined)
    return (
      <EditFormula
        frame={frame}
        viewport={viewport}
        done={(edits) => {
          ended()
          props.focusCanvas()
          if (edits.length > 0) send(edits, 'Change formula')
        }}
      />
    )
  if (contentMarks(frame) === undefined)
    return (
      <WritingField
        {...shared}
        fonts={fonts}
        touches={touches}
        done={(edit) => {
          ended()
          if (draft?.id === frame.id) {
            if (givesWords(edit) && send([...draft.edits, edit], 'Add text')) select(frame.id)
            return
          }
          // Somebody who writes on a frame that is gone gets a note, and that is not empty.
          const edits = isGone ? [edit ?? []].flat() : afterWriting(frame, edit, host.view().reader)
          if (edits.length > 0) send(edits, 'Write on a frame')
        }}
      />
    )
  return (
    <LabelField
      {...shared}
      done={(label) => {
        ended()
        if (label === undefined) return
        send(
          [
            isGone
              ? { edit: 'insertNotes', notes: [label], x: frame.x, y: frame.y }
              : frame.card === undefined
                ? { edit: 'renameFrame', id: frame.id, label }
                : { edit: 'setCard', id: frame.id, title: label },
          ],
          'Write on a frame',
        )
      }}
    />
  )
}
