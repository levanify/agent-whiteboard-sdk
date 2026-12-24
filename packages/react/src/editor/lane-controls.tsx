import { useState, type ReactNode } from 'react'
import type { Controls, WorldFrame } from './frame-properties.tsx'

interface Lanes {
  readonly frame: WorldFrame
  readonly frames: readonly WorldFrame[]
  readonly revision: number
  readonly send: Controls['send']
}

function adjacent(first: WorldFrame, other: WorldFrame) {
  if (other.id === first.id || other.locked || first.parent !== other.parent) return undefined
  if (first.y === other.y && first.height === other.height && first.x + first.width === other.x)
    return { axis: 'x', size: first.width, other } as const
  if (first.x === other.x && first.width === other.width && first.y + first.height === other.y)
    return { axis: 'y', size: first.height, other } as const
  return undefined
}

export function LaneControls({ frame, frames, revision, send }: Lanes): ReactNode {
  const [selected, setSelected] = useState<string>()
  const choices = frames.flatMap((other) => adjacent(frame, other) ?? [])
  const active = choices.find((choice) => choice.other.id === selected) ?? choices[0]
  if (!active) return null
  return (
    <div className="ao-board-fields" role="group" aria-label="Swimlanes">
      <label>
        Next lane
        <select
          aria-label="Next lane"
          className="ao-input"
          value={active.other.id}
          onChange={(event) => setSelected(event.currentTarget.value)}
        >
          {choices.map(({ axis, other }) => (
            <option key={other.id} value={other.id}>
              {(axis === 'x' ? 'Right · ' : 'Below · ') + (other.label === '' ? other.id : other.label)}
            </option>
          ))}
        </select>
      </label>
      <Divider
        key={JSON.stringify([active.other.id, active.axis, active.size])}
        first={frame.id}
        next={active}
        revision={revision}
        send={send}
      />
    </div>
  )
}

function Divider({
  first,
  next,
  revision,
  send,
}: {
  readonly first: string
  readonly next: NonNullable<ReturnType<typeof adjacent>>
  readonly revision: number
  readonly send: Controls['send']
}): ReactNode {
  const [draft, setDraft] = useState<{ readonly size: string; readonly minimum: string; readonly since: number }>()
  const current = draft ?? { size: String(next.size), minimum: '1', since: revision }
  const resize = () => {
    const request = {
      edit: 'resizeLane',
      axis: next.axis,
      lanes: [first, next.other.id],
      index: 0,
      size: Number(current.size),
      minimum: Number(current.minimum),
    } as const
    if (send([request], 'Resize lanes', current.since) || current.since !== revision) setDraft(undefined)
  }
  return (
    <form
      className="ao-board-tools"
      onSubmit={(event) => {
        event.preventDefault()
        resize()
      }}
    >
      <label>
        {next.axis === 'x' ? 'Width' : 'Height'}
        <input
          className="ao-input"
          required
          type="number"
          step="any"
          aria-label="First lane size"
          value={current.size}
          onChange={(event) => setDraft({ ...current, size: event.currentTarget.value })}
        />
      </label>
      <label>
        Minimum
        <input
          className="ao-input"
          required
          type="number"
          step="any"
          aria-label="Lane minimum"
          value={current.minimum}
          onChange={(event) => setDraft({ ...current, minimum: event.currentTarget.value })}
        />
      </label>
      <button className="ao-press" type="submit" disabled={Number(current.size) === next.size}>
        Resize lanes
      </button>
    </form>
  )
}
