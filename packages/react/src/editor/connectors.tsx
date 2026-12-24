import { type Connector, isRefusal, routeEach, semanticLabels, type Viewport } from '@agent-whiteboard/engine'
import { type ReactNode, useState } from 'react'
import { Press } from '../controls/press.tsx'
import type { Controls, WorldFrame } from './frame-properties.tsx'

interface Layer {
  readonly frames: readonly WorldFrame[]
  readonly edges: readonly Connector[]
  readonly omitted: ReadonlySet<string>
  readonly viewport: Viewport
  readonly chosen: string | undefined
  readonly choose: ((id: string) => void) | undefined
}
export function ConnectorLayer({ edges, frames, omitted, viewport, chosen, choose }: Layer): ReactNode {
  if (edges.length === 0) return null
  const selected = edges.filter((e) => !omitted.has(e.from.id) && !omitted.has(e.to.id))
  const layout = routeEach(selected, omitted.size > 0 ? frames.filter((f) => !omitted.has(f.id)) : frames)
  const blocked = layout.find((item) => isRefusal(item.path))?.path
  return (
    <>
      <svg width="100%" height="100%" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
        {layout.map(({ edge, path }) => {
          if (isRefusal(path)) return null
          const start = viewport.project({ ...path.origin, space: 'world' })
          if (isRefusal(start)) return null
          return (
            <g
              key={edge.id}
              role="img"
              aria-label={edge.label === '' ? edge.id : edge.label}
              transform={'translate(' + start.x + ' ' + start.y + ') scale(' + viewport.camera.zoom + ')'}
              fill={edge.id === chosen ? '#1f5eff' : '#192738'}
            >
              <path
                d={path.arrow.path}
                stroke={edge.id === chosen ? '#1f5eff' : '#192738'}
                strokeWidth={2}
                fill="none"
              />
              {choose === undefined ? null : (
                <path
                  d={path.arrow.path}
                  stroke="transparent"
                  strokeWidth={14 / viewport.camera.zoom}
                  fill="none"
                  style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                  onPointerDown={(event) => {
                    event.stopPropagation()
                    choose(edge.id)
                  }}
                />
              )}
              {semanticLabels(path).map(({ x, y, text }, i) => (
                <text x={x} y={y} key={i} textAnchor="middle" fontSize={12} fontFamily="Arial">
                  {text}
                </text>
              ))}
              {path.arrow.heads.map((head, index) => (
                <path
                  key={index}
                  d={head.path}
                  {...(edge.semantic?.kind === 'inheritance' ? { fill: '#ffffff', stroke: '#192738' } : {})}
                />
              ))}
              <text
                x={path.label.x - path.origin.x}
                y={path.label.y - path.origin.y - 4}
                textAnchor="middle"
                fontFamily="Arial"
              >
                {edge.label}
              </text>
            </g>
          )
        })}
      </svg>
      {isRefusal(blocked) ? (
        <p role="status" className="ao-wrong">
          {blocked.message}
        </p>
      ) : null}
    </>
  )
}

interface Options extends Controls {
  readonly revision: number
  readonly frames: readonly WorldFrame[]
  readonly edges: readonly Connector[]
  readonly blocked: ReadonlySet<string>
  readonly chosen: string | undefined
  readonly choose: (id: string | undefined) => void
}
export function ConnectorControls(props: Options): ReactNode {
  const { frames, edges, can, chosen, choose, blocked } = props
  const add = can('connectFrames'),
    change = can('reconnectFrames')
  if ((!add && !change) || frames.length < 2) return null
  const open = frames.filter((item) => !item.locked && !blocked.has(item.id))
  const editable = new Set<string>(open.map((item) => item.id))
  const candidates = change ? edges.filter((item) => editable.has(item.from.id) && editable.has(item.to.id)) : []
  const current = candidates.find((e) => e.id === chosen) ?? (add ? undefined : candidates[0])
  if (open.length < 2 || (!add && !current)) return null
  return (
    <div className="ao-board-fields">
      {candidates.length > 0 ? (
        <select
          className="ao-input"
          aria-label="Choose a connector"
          value={current?.id ?? ''}
          onChange={(e) => choose(e.currentTarget.value === '' ? undefined : e.currentTarget.value)}
        >
          {add ? <option value="">New connector</option> : null}
          {candidates.map((e) => (
            <option key={e.id} value={e.id}>
              {e.label === '' ? e.id : e.label}
            </option>
          ))}
        </select>
      ) : null}
      <Endpoints
        key={(current?.id ?? 'new') + '/' + props.revision}
        options={open}
        initialEdge={current}
        send={props.send}
        revision={props.revision}
      />
      {current === undefined || !can('disconnectFrames') ? null : (
        <Press
          icon="bin"
          says="Delete connector"
          onPress={() => {
            if (props.send([{ edit: 'disconnectFrames', id: current.id }], 'Delete connector', props.revision))
              choose(undefined)
          }}
        />
      )}
    </div>
  )
}
const sides = ['left', 'right', 'top', 'bottom'] as const
interface Edit {
  readonly options: readonly WorldFrame[]
  readonly initialEdge: Connector | undefined
  readonly send: Controls['send']
  readonly revision: number
}
function Endpoints({ options, initialEdge, send, revision }: Edit): ReactNode {
  const [from, setFrom] = useState<string>(() => initialEdge?.from.id ?? options[0]?.id ?? '')
  const [to, setTo] = useState<string>(() => initialEdge?.to.id ?? options[1]?.id ?? '')
  const [label, setLabel] = useState<string>(initialEdge?.label ?? '')
  type Side = Connector['from']['side']
  const [start, setStart] = useState<Side>(initialEdge?.from.side ?? 'right')
  const [end, setEnd] = useState<Side>(initialEdge?.to.side ?? 'left')
  const port = (
    name: string,
    value: string,
    change: (value: string) => void,
    side: Side,
    turn: (side: Side) => void,
  ) => (
    <label>
      {name}
      <select
        className="ao-input"
        aria-label={'Connector ' + name}
        value={value}
        onChange={(e) => change(e.currentTarget.value)}
      >
        {options.map((item) => (
          <option key={item.id} value={item.id}>
            {item.label === '' ? item.id : item.label}
          </option>
        ))}
      </select>
      <select
        aria-label={'Connector ' + name + ' side'}
        className="ao-input"
        value={side}
        onChange={(e) => {
          const value = e.currentTarget.value
          const next = sides.find((s) => s === value)
          if (next !== undefined) turn(next)
        }}
      >
        {sides.map((side) => (
          <option key={side} value={side}>
            {side}
          </option>
        ))}
      </select>
    </label>
  )
  const title = initialEdge ? 'Reconnect frames' : 'Connect frames'
  return (
    <form
      className="ao-board-ports"
      onSubmit={(event) => {
        event.preventDefault()
        if (from === to) return
        const ports = { from: { id: from, side: start }, to: { id: to, side: end } }
        send(
          [
            initialEdge
              ? { edit: 'reconnectFrames', id: initialEdge.id, ...ports }
              : { edit: 'connectFrames', label, ...ports },
          ],
          title,
          revision,
        )
      }}
    >
      {port('from', from, setFrom, start, setStart)}
      {port('to', to, setTo, end, setEnd)}
      {initialEdge ? null : (
        <label>
          Label
          <input
            aria-label="Connector label"
            className="ao-input"
            maxLength={32767}
            value={label}
            onChange={(e) => setLabel(e.currentTarget.value)}
          />
        </label>
      )}
      <button className="ao-press" type="submit" disabled={from === to}>
        {title}
      </button>
    </form>
  )
}
