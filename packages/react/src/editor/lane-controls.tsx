import { type ReactNode, useState } from 'react'
import { phrase } from '../language/phrase.ts'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import { insideOf, nameOf } from './tree.ts'

interface Lanes {
  readonly frame: WorldFrame
  readonly frames: readonly WorldFrame[]
  readonly revision: number
  readonly send: Controls['send']
}

function adjacent(first: WorldFrame, other: WorldFrame) {
  if (other.id === first.id || other.locked || first.lane !== undefined || first.parent !== other.parent)
    return undefined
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
  const inside = insideOf(frames)
  return (
    <div className="ao-board-fields" role="group" aria-label={phrase('Swimlanes')}>
      <label>
        {phrase('Next lane')}
        <select
          aria-label={phrase('Next lane')}
          className="ao-input"
          value={active.other.id}
          onChange={(event) => setSelected(event.currentTarget.value)}
        >
          {choices.map(({ axis, other }) => (
            <option key={other.id} value={other.id}>
              {axis === 'x'
                ? phrase('Right · {other}', { other: nameOf(other, inside) })
                : phrase('Below · {other}', { other: nameOf(other, inside) })}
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
        {next.axis === 'x' ? phrase('Width') : phrase('Height')}
        <input
          className="ao-input"
          required
          type="number"
          step="any"
          aria-label={phrase('First lane size')}
          value={current.size}
          onChange={(event) => setDraft({ ...current, size: event.currentTarget.value })}
        />
      </label>
      <label>
        {phrase('Minimum')}
        <input
          className="ao-input"
          required
          type="number"
          step="any"
          aria-label={phrase('Lane minimum')}
          value={current.minimum}
          onChange={(event) => setDraft({ ...current, minimum: event.currentTarget.value })}
        />
      </label>
      <button className="ao-press" type="submit" disabled={Number(current.size) === next.size}>
        {phrase('Resize lanes')}
      </button>
    </form>
  )
}
