import { dated, phrase } from '@agent-whiteboard/react'
import { type FormEvent, type ReactNode, useState } from 'react'
import { begin, update } from './action-model.ts'
import { useModel } from './model.ts'
import { messageOf } from './resource.ts'

/** Runs one action at a time and keeps what went wrong. */
export function useAction() {
  const [state, change] = useModel(begin, update)
  const run = async (asked: () => Promise<unknown>): Promise<void> => {
    for (const { work } of change({ _tag: 'Asked', work: asked }))
      try {
        await work()
        change({ _tag: 'Done' })
      } catch (error) {
        change({ _tag: 'Failed', error: messageOf(error) })
      }
  }
  return { ...state, run }
}
export function Form({
  children,
  onSend,
}: {
  readonly children: ReactNode
  readonly onSend: (fields: FormData, form: HTMLFormElement) => void
}): ReactNode {
  return (
    <form
      className="aw-form"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        onSend(new FormData(event.currentTarget), event.currentTarget)
      }}
    >
      {children}
    </form>
  )
}
export function Dialog({
  title,
  close,
  children,
}: {
  readonly title: string
  readonly close: () => void
  readonly children: ReactNode
}): ReactNode {
  return (
    <dialog ref={openDialog} className="ao ao-question" aria-label={title} onClose={close}>
      <div className="aw-row">
        <h2>{title}</h2>
        <span className="ao-spread" />
        <button type="button" className="ao-press" onClick={close}>
          {phrase('Close')}
        </button>
      </div>
      {children}
    </dialog>
  )
}
export const openDialog = (dialog: HTMLDialogElement | null): void => {
  if (dialog !== null && !dialog.open) dialog.showModal()
}
export const Wrong = ({ error }: { readonly error: string | undefined }): ReactNode =>
  error === undefined ? null : (
    <p role="alert" className="ao-wrong">
      {error}
    </p>
  )

export function CopyField({ label, value }: { readonly label: string; readonly value: string }): ReactNode {
  const [copied, setCopied] = useState(false)
  return (
    <label className="ao-field">
      {label}
      <span className="aw-row">
        <input className="ao-input" readOnly value={value} onFocus={(event) => event.currentTarget.select()} />
        <button
          type="button"
          className="ao-press"
          data-look="plain"
          onClick={() =>
            void navigator.clipboard.writeText(value).then(
              () => setCopied(true),
              () => undefined,
            )
          }
        >
          {copied ? phrase('Copied') : phrase('Copy')}
        </button>
      </span>
    </label>
  )
}
export const when = (at: string): string => dated(at, { dateStyle: 'medium', timeStyle: 'short' })
export const clock = (at: string): string => dated(at, { timeStyle: 'short' })
export const day = (at: string): string => dated(at, { dateStyle: 'medium' })
