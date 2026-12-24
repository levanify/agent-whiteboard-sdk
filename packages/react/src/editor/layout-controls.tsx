import { type ReactNode, useState } from 'react'
import { Press } from '../controls/press.tsx'
import type { Command, Controls, WorldFrame } from './frame-properties.tsx'
import { BranchControls } from './mind-map.tsx'

interface Input extends Controls {
  readonly actor: string | undefined
  readonly blocked: ReadonlySet<string>
  readonly frame: WorldFrame
  readonly frames: readonly WorldFrame[]
  readonly revision: number
}

export function LayoutControls(input: Input): ReactNode {
  const { can, frames, revision } = input
  const [panel, open] = useState<{ readonly kind: 'arrange' | 'style' | 'map'; readonly since: number }>()
  const map = can('addBranch') || (can('moveBranch') && input.frame.branches !== undefined)
  const style = can('styleFrame'),
    arrange = can('arrangeFrames') && frames.length > 1
  const toggle = (kind: 'arrange' | 'style' | 'map') =>
    open(panel?.kind === kind ? undefined : { kind, since: revision })
  const apply: Controls['send'] = (edits, message) => {
    const accepted = input.send(edits, message, panel?.since)
    if (accepted || panel?.since !== revision) open(undefined)
    return accepted
  }
  return (
    <div className="ao-board-fields" role="group" aria-label="Board layout">
      {style ? <Press says="Style" onPress={() => toggle('style')} /> : null}
      {arrange ? <Press says="Arrange" onPress={() => toggle('arrange')} /> : null}
      {map ? <Press says="Mind map" onPress={() => toggle('map')} /> : null}
      {map && panel?.kind === 'map' ? <BranchControls {...input} key={revision} /> : null}
      {arrange && panel?.kind === 'arrange' ? <Arrange {...input} send={apply} /> : null}
      {style && panel?.kind === 'style' ? <Style {...input} send={apply} /> : null}
    </div>
  )
}

function Arrange({ frame, frames, send }: Input): ReactNode {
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
        With
        <select
          className="ao-input"
          aria-label="Arrange with"
          multiple
          size={3}
          value={ids}
          onChange={(event) => setIds(Array.from(event.currentTarget.selectedOptions, (o) => o.value))}
        >
          {frames
            .filter((other) => other.id !== frame.id && !other.locked)
            .map((other) => (
              <option key={other.id} value={other.id}>
                {other.label === '' ? other.id : other.label}
              </option>
            ))}
        </select>
      </label>
      <label>
        Axis
        <select
          className="ao-input"
          aria-label="Arrange axis"
          value={axis}
          onChange={(event) => setAxis(event.currentTarget.value === 'x' ? 'x' : 'y')}
        >
          <option value="x">Horizontal</option>
          <option value="y">Vertical</option>
        </select>
      </label>
      <label>
        Align
        <select
          className="ao-input"
          aria-label="Alignment"
          value={mode}
          onChange={(event) => {
            const next = event.currentTarget.value
            if (next === 'start' || next === 'center' || next === 'end' || next === 'distribute') setMode(next)
          }}
        >
          <option value="start">{axis === 'x' ? 'Left' : 'Top'}</option>
          <option value="center">Center</option>
          <option value="end">{axis === 'x' ? 'Right' : 'Bottom'}</option>
          <option value="distribute">Equal gaps</option>
        </select>
      </label>
      <button type="submit" className="ao-press" disabled={ids.length < (mode === 'distribute' ? 2 : 1)}>
        Arrange frames
      </button>
    </form>
  )
}

function Style({ frame, send, frames, blocked, actor }: Input): ReactNode {
  const [width, setWidth] = useState(String(frame.width)),
    [height, setHeight] = useState(String(frame.height))
  const [owner, setOwner] = useState<'keep' | 'self' | 'clear'>('keep')
  const [selection, select] = useState<readonly string[]>([])
  const options = frames.filter(
    (item) =>
      item.id !== frame.id &&
      !item.locked &&
      !blocked.has(item.id) &&
      item.style?.preset === 'note' &&
      item.artwork === undefined,
  )
  const current = frame.style
  const [preset, setPreset] = useState<'rect' | 'note' | 'diamond'>(current?.preset ?? 'rect')
  const [fill, setFill] = useState(String(current?.fill ?? '#ffffff'))
  const [colour, setColour] = useState(String(current?.colour ?? '#192738'))
  const [size, setSize] = useState(String(current?.size ?? 14))
  const [rotation, setRotation] = useState(String(current?.degrees ?? 0))
  const sticky = preset === 'note' && frame.artwork === undefined
  const [bold, setBold] = useState(current?.bold ?? false),
    [italic, setItalic] = useState(current?.italic ?? false)
  return (
    <form
      className="ao-board-tools"
      onSubmit={(event) => {
        event.preventDefault()
        const updates: Command[] = [
          {
            edit: 'styleFrame',
            id: frame.id,
            preset,
            fill,
            colour,
            size: Number(size),
            degrees: Number(rotation),
            bold,
            italic,
            ...(sticky
              ? { note: { width: Number(width), height: Number(height), ...(owner === 'keep' ? {} : { owner }) } }
              : {}),
          },
        ]
        if (sticky)
          for (const item of options) {
            if (selection.includes(item.id) && item.style)
              updates.push({ edit: 'styleFrame', id: item.id, ...item.style, fill })
          }
        send(updates, updates.length === 1 ? 'Style frame' : 'Recolor notes')
      }}
    >
      <label>
        Shape
        <select
          className="ao-input"
          aria-label="Frame shape"
          value={preset}
          onChange={(event) => {
            const next = event.currentTarget.value
            if (next === 'rect' || next === 'note' || next === 'diamond') setPreset(next)
          }}
        >
          <option value="rect">Rectangle</option>
          <option value="diamond">Diamond</option>
          <option value="note">Note</option>
        </select>
      </label>
      {sticky ? (
        <>
          <label>
            Width
            <input
              aria-label="Note width"
              className="ao-input"
              type="number"
              min={0}
              step="any"
              required
              value={width}
              onChange={(e) => setWidth(e.currentTarget.value)}
            />
          </label>
          <label>
            Height
            <input
              aria-label="Note height"
              className="ao-input"
              type="number"
              min={0}
              step="any"
              required
              value={height}
              onChange={(e) => setHeight(e.currentTarget.value)}
            />
          </label>
          <label>
            Attribution
            <select
              aria-label="Note attribution"
              className="ao-input"
              value={owner}
              onChange={(e) => {
                const next = e.currentTarget.value
                if (next === 'self' || next === 'keep' || next === 'clear') setOwner(next)
              }}
            >
              <option value="keep">Keep current</option>
              {frame.noteOwner === undefined ? (
                <option value="self">Assign to me</option>
              ) : frame.noteOwner === actor ? (
                <option value="clear">Release mine</option>
              ) : null}
            </select>
          </label>
          {options.length === 0 ? null : (
            <label>
              Also recolor
              <select
                multiple
                size={2}
                className="ao-input"
                aria-label="Also recolor"
                value={selection}
                onChange={(e) => select(Array.from(e.currentTarget.selectedOptions, (item) => item.value))}
              >
                {options.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label === '' ? item.id : item.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </>
      ) : null}
      <label>
        Rotation
        <input
          className="ao-input"
          aria-label="Frame rotation"
          type="number"
          min={-360}
          max={360}
          required
          step="any"
          value={rotation}
          onChange={(event) => setRotation(event.currentTarget.value)}
        />
      </label>
      <label>
        Fill
        <input
          className="ao-input"
          aria-label="Frame fill"
          size={8}
          required
          pattern="#[0-9A-Fa-f]{6}"
          value={fill}
          onChange={(event) => setFill(event.currentTarget.value)}
        />
      </label>
      <label>
        Text
        <input
          className="ao-input"
          aria-label="Frame text color"
          size={8}
          required
          pattern="#[0-9A-Fa-f]{6}"
          value={colour}
          onChange={(event) => setColour(event.currentTarget.value)}
        />
      </label>
      <label>
        Size
        <input
          className="ao-input"
          aria-label="Frame text size"
          type="number"
          min={0}
          max={1000}
          required
          step="any"
          value={size}
          onChange={(event) => setSize(event.currentTarget.value)}
        />
      </label>
      <label>
        <input type="checkbox" checked={bold} onChange={(event) => setBold(event.currentTarget.checked)} /> Bold
      </label>
      <label>
        <input type="checkbox" checked={italic} onChange={(event) => setItalic(event.currentTarget.checked)} /> Italic
      </label>
      <button type="submit" className="ao-press">
        Apply style
      </button>
    </form>
  )
}
