import { type ReactNode, useState } from 'react'
import { Press } from '../controls/press.tsx'
import { phrase } from '../language/phrase.ts'

/** What somebody was writing in a cell that is not there any more. The field has the focus, so typing goes on in it. */
export function LostWords({
  text,
  change,
  close,
}: {
  readonly text: string
  readonly change: (text: string) => void
  readonly close: (field: Element) => void
}): ReactNode {
  const [isCopied, setCopied] = useState(false)
  return (
    <section
      className="ao-lost-words"
      aria-label={phrase('Not saved')}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Escape') close(event.currentTarget)
      }}
    >
      <p role="alert">{phrase('This could not be saved in its cell. Copy it, or it is gone when you close this.')}</p>
      <textarea
        autoFocus
        className="ao-input"
        aria-label={phrase('What you wrote')}
        rows={2}
        value={text}
        onFocus={({ currentTarget: field }) => field.setSelectionRange(field.value.length, field.value.length)}
        onChange={(event) => {
          setCopied(false)
          change(event.currentTarget.value)
        }}
      />
      <div className="ao-question-buttons">
        <Press says={phrase('Close')} look="plain" onPress={() => close(document.activeElement ?? document.body)} />
        <Press
          says={isCopied ? phrase('Copied') : phrase('Copy')}
          look="main"
          onPress={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}
        />
      </div>
    </section>
  )
}
