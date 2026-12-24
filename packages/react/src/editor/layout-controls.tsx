import { type ReactNode, useState } from 'react'
import { Press } from '../controls/press.tsx'
import { phrase } from '../language/phrase.ts'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import { BranchControls } from './mind-map.tsx'
import { StyleControls } from './style-controls.tsx'
import { insideOf, nameOf } from './tree.ts'

interface Input extends Controls {
  readonly actor: string | undefined
  readonly frame: WorldFrame
  readonly frames: readonly WorldFrame[]
  readonly revision: number
}

export function LayoutControls(input: Input): ReactNode {
  const { can, frames, revision } = input
  const [panel, open] = useState<{ readonly kind: 'arrange' | 'map'; readonly since: number }>()
  const map = can('addBranch') || (can('moveBranch') && input.frame.branches !== undefined)
  const arrange = can('arrangeFrames') && frames.length > 1
  const toggle = (kind: 'arrange' | 'map') => open(panel?.kind === kind ? undefined : { kind, since: revision })
  const apply: Controls['send'] = (edits, message) => {
    const accepted = input.send(edits, message, panel?.since)
    if (accepted || panel?.since !== revision) open(undefined)
    return accepted
  }
  const layout = arrange || map
  return (
    <>
      {can('restyleFrames') ? (
        <StyleControls targets={[input.frame]} actor={input.actor} revision={revision} can={can} send={input.send} />
      ) : null}
      {layout ? (
        <div className="ao-board-fields" role="group" aria-label={phrase('Board layout')}>
          {arrange ? <Press says={phrase('Arrange')} onPress={() => toggle('arrange')} /> : null}
          {map ? <Press says={phrase('Mind map')} onPress={() => toggle('map')} /> : null}
          {map && panel?.kind === 'map' ? <BranchControls {...input} key={revision} /> : null}
          {arrange && panel?.kind === 'arrange' ? <Arrange {...input} send={apply} /> : null}
        </div>
      ) : null}
    </>
  )
}

function Arrange({ frame, frames, send }: Input): ReactNode {
  const inside = insideOf(frames)
  const [ids, setIds] = useState<readonly string[]>([])
  const [axis, setAxis] = useState<'x' | 'y'>('x')
  const [mode, setMode] = useState<'start' | 'center' | 'end' | 'distribute'>('start')
  return (
    <form
      className="ao-board-tools"
      onSubmit={(event) => {
        event.preventDefault()
        send([{ edit: 'arrangeFrames', axis, mode, ids: [frame.id, ...ids] }], 'Arrange frames')
      }}
    >
      <label>
        {phrase('With')}
        <select
          className="ao-input"
          aria-label={phrase('Arrange with')}
          multiple
          size={3}
          value={ids}
          onChange={(event) => setIds(Array.from(event.currentTarget.selectedOptions, (o) => o.value))}
        >
          {frames
            .filter((other) => other.id !== frame.id && !other.locked)
            .map((other) => (
              <option key={other.id} value={other.id}>
                {nameOf(other, inside)}
              </option>
            ))}
        </select>
      </label>
      <label>
        {phrase('Axis')}
        <select
          className="ao-input"
          aria-label={phrase('Arrange axis')}
          value={axis}
          onChange={(event) => setAxis(event.currentTarget.value === 'x' ? 'x' : 'y')}
        >
          <option value="x">{phrase('Horizontal')}</option>
          <option value="y">{phrase('Vertical')}</option>
        </select>
      </label>
      <label>
        {phrase('Align')}
        <select
          className="ao-input"
          aria-label={phrase('Alignment')}
          value={mode}
          onChange={(event) => {
            const next = event.currentTarget.value
            if (next === 'start' || next === 'center' || next === 'end' || next === 'distribute') setMode(next)
          }}
        >
          <option value="start">{axis === 'x' ? phrase('Left') : phrase('Top')}</option>
          <option value="center">{phrase('Centre')}</option>
          <option value="end">{axis === 'x' ? phrase('Right') : phrase('Bottom')}</option>
          <option value="distribute">{phrase('Equal gaps')}</option>
        </select>
      </label>
      <button type="submit" className="ao-press" disabled={ids.length < (mode === 'distribute' ? 2 : 1)}>
        {phrase('Arrange frames')}
      </button>
    </form>
  )
}
