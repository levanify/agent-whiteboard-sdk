import { type ReactNode, useState } from 'react'
import { LongSelect } from '../controls/long-select.tsx'
import { Press } from '../controls/press.tsx'
import { phrase } from '../language/phrase.ts'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import { insideOf, nameOf } from './tree.ts'

interface Input extends Controls {
  readonly frame: WorldFrame
  readonly frames: readonly WorldFrame[]
  readonly revision: number
}

export function LayerControls({ frame, frames, can, send, revision }: Input): ReactNode {
  const [selection, setSelection] = useState<{ readonly relativeTo: string; readonly since: number }>()
  const others = can('stackFrame')
    ? frames.filter((other) => other.id !== frame.id && other.parent === frame.parent && !other.locked)
    : []
  const reference = others[0],
    inside = insideOf(frames)
  const hide = can('hideFrame')
  if (reference === undefined && !hide) return null
  const move = (position: 'above' | 'below') => {
    if (!selection) return
    send(
      [{ edit: 'stackFrame', id: frame.id, relativeTo: selection.relativeTo, position }],
      position === 'above' ? 'Move above' : 'Move below',
      selection.since,
    )
    setSelection(undefined)
  }
  return (
    <div className="ao-board-fields" role="group" aria-label={phrase('Board layers')}>
      <Press
        says={phrase('Layers')}
        onPress={() => setSelection(selection ? undefined : { relativeTo: reference?.id ?? '', since: revision })}
      />
      {frame.hidden ? <span>{phrase('Hidden in presentation')}</span> : null}
      {selection && reference ? (
        <>
          <label>
            {phrase('Relative to')}
            <LongSelect
              label={phrase('Relative frame')}
              disabled={false}
              value={selection.relativeTo}
              choices={others}
              says={(item) => nameOf(item, inside)}
              change={(relativeTo) => setSelection({ ...selection, relativeTo })}
            />
          </label>
          <Press says={phrase('Move above')} onPress={() => move('above')} />
          <Press says={phrase('Move below')} onPress={() => move('below')} />
        </>
      ) : null}
      {selection && hide ? (
        <Press
          says={frame.hidden ? phrase('Show in presentation') : phrase('Hide in presentation')}
          onPress={() => {
            send(
              [{ edit: 'hideFrame', id: frame.id, hidden: !frame.hidden }],
              'Change presentation visibility',
              selection.since,
            )
            setSelection(undefined)
          }}
        />
      ) : null}
    </div>
  )
}
