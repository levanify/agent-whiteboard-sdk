import { type ReactNode, useState } from 'react'
import { enterLeaves } from '../controls/enter-leaves.ts'
import { restIn, Unsaved } from './unsaved.ts'

/** Saves when you leave it or press Enter. */
export function CellField({
  says,
  value,
  save,
  type,
  off,
  lost,
}: {
  readonly says: string
  readonly value: string
  readonly save: (value: string) => void
  readonly type?: 'text' | 'date' | 'number'
  readonly off?: boolean
  /** Told what somebody wrote if the field goes away before it is saved. */
  readonly lost?: (text: string) => void
}): ReactNode {
  const [text, setText] = useState(value),
    [{ watch, write: remember }] = useState(
      () =>
        new Unsaved((text, field) => {
          if (lost === undefined) return
          restIn(field)
          lost(text)
        }),
    )
  return (
    <input
      ref={watch}
      type={type ?? 'text'}
      min={type === 'number' ? 0 : undefined}
      aria-label={says}
      className="ao-board-cell"
      maxLength={2000}
      disabled={off}
      value={text}
      data-was={value}
      onChange={({ currentTarget: { value: next } }) => {
        setText(next)
        remember(next === value ? undefined : next)
      }}
      onBlur={() => {
        remember(undefined)
        if (text !== value) save(text)
      }}
      onKeyDown={enterLeaves}
    />
  )
}
