import { type ReactNode, useState } from 'react'
import { phrase } from '../language/phrase.ts'
import type { Controls, WorldFrame } from './frame-properties.tsx'

/** What a frame shows, in words. A picture has this field among its own. */
export function Describing({
  frame: { id, alt: before, data },
  can,
  send,
}: Controls & { readonly frame: WorldFrame }): ReactNode {
  const alt: string = before ?? '',
    [says, setSays] = useState(alt)
  return (
    <form
      className="ao-panel-part"
      aria-label={phrase('Description')}
      onSubmit={(event) => {
        event.preventDefault()
        if (says.trim() !== alt) send([{ edit: 'describeFrame', id, alt: says }], 'Describe a frame')
      }}
    >
      <label className="ao-field">
        {phrase('Description')}
        <textarea
          className="ao-input"
          rows={2}
          maxLength={2000}
          placeholder={phrase('For people who listen to the board')}
          value={says}
          disabled={!can('describeFrame')}
          onChange={(event) => setSays(event.currentTarget.value)}
        />
      </label>
      {says.trim() === alt ? null : (
        <button type="submit" className="ao-press" data-look="main">
          {phrase('Apply description')}
        </button>
      )}
      {data === undefined ? null : (
        <p className="ao-quiet">
          {phrase('Kept by programs: {data}', { data: data.map(({ name, value }) => `${name} ${value}`).join(', ') })}
        </p>
      )}
    </form>
  )
}
