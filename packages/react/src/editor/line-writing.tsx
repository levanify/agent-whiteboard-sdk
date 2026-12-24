import { isRefusal, type Route, type Viewport } from '@agent-whiteboard/engine'
import { type ReactNode, useState } from 'react'
import { phrase } from '../language/phrase.ts'
import { writingKey } from './keys.ts'
import { onCanvas } from './on-canvas.ts'

interface Write {
  /** What the label says now, and where its middle is on the board. */
  readonly label: { readonly x: number; readonly y: number; readonly text: string }
  readonly look: Route['look']
  readonly viewport: Viewport
  readonly revision: number
  /** With the new label, unless it stays as it was, and with the revision that this person saw when they began. */
  readonly done: (label: string | undefined, since: number) => void
}
/** Writing on the line itself. Enter and Escape keep it, Shift+Enter starts a line. */
export function LineWriting({ label, look, viewport, revision, done }: Write): ReactNode {
  const at = viewport.project({ space: 'world', x: label.x, y: label.y })
  const [begun] = useState(() => ({ text: label.text, revision }))
  if (isRefusal(at)) return null
  return (
    <textarea
      autoFocus
      aria-label={phrase('Label of the line')}
      className="ao-line-writing"
      maxLength={32767}
      rows={label.text.split('\n').length}
      defaultValue={begun.text}
      style={{
        left: at.x,
        top: at.y,
        ...(look.labelFill === undefined || look.labelFill === 'none'
          ? { color: onCanvas(look.labelColour) }
          : { color: look.labelColour, background: look.labelFill }),
        fontSize: Math.max(11, look.labelSize * viewport.camera.zoom),
      }}
      onFocus={(event) => event.currentTarget.select()}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onBlur={({ currentTarget: { value } }) => done(value === begun.text ? undefined : value, begun.revision)}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.nativeEvent.isComposing) return
        if (writingKey(event) !== 'keep') return
        event.preventDefault()
        // The field goes away, and the focus goes to the line.
        event.currentTarget.blur()
      }}
    />
  )
}
