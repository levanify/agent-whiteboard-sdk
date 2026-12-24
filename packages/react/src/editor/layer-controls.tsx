import { type ReactNode, useState } from 'react'
import { Press } from '../controls/press.tsx'
import type { Controls, WorldFrame } from './frame-properties.tsx'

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
  const reference = others[0]
  const hide = can('hideFrame')
  if (reference === undefined && !hide) return null
  const move = (position: 'above' | 'below') => {
    if (!selection) return
    send(
      [{ edit: 'stackFrame', id: frame.id, relativeTo: selection.relativeTo, position }],
      'Move ' + position,
      selection.since,
    )
    setSelection(undefined)
  }
  return (
    <div className="ao-board-fields" role="group" aria-label="Board layers">
      <Press
        says="Layers"
        onPress={() => setSelection(selection ? undefined : { relativeTo: reference?.id ?? '', since: revision })}
      />
      {frame.hidden ? <span>Hidden in presentation</span> : null}
      {selection && reference ? (
        <>
          <label>
            Relative to
            <select
              className="ao-input"
              aria-label="Relative frame"
              value={selection.relativeTo}
              onChange={(event) => setSelection({ ...selection, relativeTo: event.currentTarget.value })}
            >
              {others.map((other) => (
                <option key={other.id} value={other.id}>
                  {other.label === '' ? other.id : other.label}
                </option>
              ))}
            </select>
          </label>
          <Press says="Move above" onPress={() => move('above')} />
          <Press says="Move below" onPress={() => move('below')} />
        </>
      ) : null}
      {selection && hide ? (
        <Press
          says={frame.hidden ? 'Show in presentation' : 'Hide in presentation'}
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
