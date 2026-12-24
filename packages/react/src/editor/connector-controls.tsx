import { type Connector, framesOf } from '@agent-whiteboard/engine'
import { type ReactNode, useState } from 'react'
import { LongSelect } from '../controls/long-select.tsx'
import { Press } from '../controls/press.tsx'
import { nameIn, phrase } from '../language/phrase.ts'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import { LineStyle } from './line-style.tsx'
import { sideNames } from './steps.ts'
import type { Telling } from './telling.ts'

interface Options extends Controls {
  readonly revision: number
  readonly frames: readonly WorldFrame[]
  readonly edges: readonly Connector[]
  readonly blocked: ReadonlySet<string>
  readonly chosen: string | undefined
  readonly choose: (id: string | undefined) => void
  readonly remove: () => void
  readonly tell: Telling
}
export function ConnectorControls(props: Options): ReactNode {
  const { frames, edges, can, chosen, choose, remove, blocked, send, revision, tell } = props
  if (!can('reconnectFrames')) return null
  const open = frames.filter((item) => !item.locked && !blocked.has(item.id))
  const editable = new Set<string>(open.map((item) => item.id))
  const candidates = edges.filter((edge) => framesOf(edge).every((id) => editable.has(id)))
  const current = candidates.find((edge) => edge.id === chosen)
  if (current === undefined && edges.some((edge) => edge.id === chosen))
    return <p className="ao-panel-part ao-quiet">{phrase('Unlock the frames at its ends to change this connector.')}</p>
  if (candidates.length === 0 && open.length < 2) return null
  const ends = (
    <Endpoints
      key={`${current?.id}/${revision}`}
      tell={tell}
      options={open}
      current={current}
      send={send}
      revision={revision}
    />
  )
  return (
    <>
      <div className="ao-board-fields">
        {candidates.length > 0 ? (
          <LongSelect
            label={phrase('Choose a connector')}
            disabled={false}
            value={current?.id ?? ''}
            choices={candidates}
            none={phrase('New connector')}
            says={tell.line}
            change={(id) => choose(id === '' ? undefined : id)}
          />
        ) : null}
        {current === undefined && open.length > 1 ? ends : null}
      </div>
      {current === undefined ? null : (
        <>
          <LineStyle key={current.id} edges={[current]} send={send} revision={revision} />
          <details className="ao-panel-part">
            <summary>{phrase('Ends')}</summary>
            {ends}
          </details>
          <div className="ao-panel-part ao-sides">
            {current.via === undefined ? null : (
              <Press
                look="plain"
                says={phrase('Remove bends')}
                onPress={() => send([{ edit: 'bendConnector', id: current.id, bends: [] }], 'Remove bends', revision)}
              />
            )}
            <Press icon="bin" look="plain" says={phrase('Delete connector')} onPress={remove} />
          </div>
        </>
      )}
    </>
  )
}
const sides = ['auto', ...sideNames] as const
type Port = Connector['from'] | { readonly id: string; readonly side: (typeof sides)[number] }
interface Edit {
  readonly tell: Telling
  readonly options: readonly WorldFrame[]
  readonly current: Connector | undefined
  readonly send: Controls['send']
  readonly revision: number
}
function Endpoints({ tell, options, current, send, revision }: Edit): ReactNode {
  const first = (index: number): Port => ({ id: options[index]?.id ?? '', side: 'auto' })
  const [from, setFrom] = useState<Port>(() => current?.from ?? first(0))
  const [to, setTo] = useState<Port>(() => current?.to ?? first(1))
  const [label, setLabel] = useState('')
  const port = (name: 'from' | 'to', value: Port, loose: Port | undefined, change: (value: Port) => void) => (
    <label>
      {name === 'from' ? phrase('from') : phrase('to')}
      <LongSelect
        label={name === 'from' ? phrase('Connector from') : phrase('Connector to')}
        disabled={false}
        value={'id' in value ? value.id : ''}
        choices={options}
        none={loose === undefined || 'id' in loose ? undefined : phrase('A place on the board')}
        says={(item) => tell.frame(item).name}
        change={(id) => {
          if (id !== '') change({ id, side: 'side' in value ? value.side : 'auto' })
          else if (loose !== undefined) change(loose)
        }}
      />
      {'id' in value ? (
        <select
          aria-label={name === 'from' ? phrase('Connector from side') : phrase('Connector to side')}
          className="ao-input"
          value={value.side}
          onChange={(e) => {
            const side = sides.find((one) => one === e.currentTarget.value)
            if (side !== undefined) change({ id: value.id, side })
          }}
        >
          {sides.map((side) => (
            <option key={side} value={side}>
              {nameIn(side)}
            </option>
          ))}
        </select>
      ) : null}
    </label>
  )
  const title = current ? 'Reconnect frames' : 'Connect frames',
    isSame = 'id' in from && 'id' in to && from.id === to.id
  return (
    <form
      className="ao-board-ports"
      onSubmit={(event) => {
        event.preventDefault()
        if (isSame) return
        send(
          [
            current
              ? { edit: 'reconnectFrames', id: current.id, from, to }
              : { edit: 'connectFrames', label, from, to },
          ],
          title,
          revision,
        )
      }}
    >
      {port('from', from, current?.from, setFrom)}
      {port('to', to, current?.to, setTo)}
      {current ? null : (
        <label>
          {phrase('Label')}
          <input
            aria-label={phrase('Connector label')}
            className="ao-input"
            maxLength={32767}
            value={label}
            onChange={(e) => setLabel(e.currentTarget.value)}
          />
        </label>
      )}
      <button className="ao-press" type="submit" disabled={isSame}>
        {nameIn(title)}
      </button>
    </form>
  )
}
