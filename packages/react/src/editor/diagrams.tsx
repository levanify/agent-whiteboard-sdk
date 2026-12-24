import { cardinality, counts, diagram } from '@agent-whiteboard/engine'
import { useState, type ReactNode } from 'react'
import { Press } from '../controls/press.tsx'
import type { Controls } from './frame-properties.tsx'

interface Request extends Controls {
  readonly center: { readonly x: number; readonly y: number }
  readonly revision: number
}
export function DiagramControls(props: Request): ReactNode {
  const [since, open] = useState<number>()
  if (!props.can('importFlow') && !props.can('importDiagram') && !props.can('insertDiagram')) return null
  if (since === undefined) return <Press says="Diagram" onPress={() => open(props.revision)} />
  return <Composer {...props} since={since} close={() => open(undefined)} refresh={() => open(props.revision)} />
}
interface Input extends Request {
  readonly since: number
  readonly close: () => void
  readonly refresh: () => void
}

function link() {
  return { from: 'p1', to: 'p2', start: 'one', end: 'zeroOrMany', label: '', kind: 'association' }
}
function Composer({ center, revision, can, send, since, close, refresh }: Input): ReactNode {
  const flow = can('importFlow'),
    models = can('importDiagram'),
    typed = can('insertDiagram')
  const [mode, setMode] = useState(flow || models ? 'mermaid' : 'class')
  const [x, setX] = useState(String(center.x)),
    [y, setY] = useState(String(center.y))
  const [source, write] = useState('')
  const [people, change] = useState(['', ''])
  const [links, update] = useState([link()])
  const [error, report] = useState('')
  const origin = { x: Number(x), y: Number(y) }
  const submit = () => {
    report('')
    if (mode === 'mermaid') {
      const edit = /^\s*(?:flowchart|graph)\b/.test(source) ? 'importFlow' : 'importDiagram'
      if (!can(edit)) return report('Choose one of the available Mermaid formats.')
      if (send([{ edit, ...origin, source }], 'Import diagram', since)) close()
      return
    }
    const participants = people.map((label, index) => ({ label, key: 'p' + String(index + 1) }))
    const relations = links.map(({ from, to, label, start, end, kind }) => {
      const ports = { from, to, label }
      return mode === 'er'
        ? { ...ports, kind: 'er', start, end }
        : { ...ports, kind: mode === 'sequence' ? 'message' : kind }
    })
    if (
      relations.some(
        (r) =>
          r.from === r.to || !participants.some((p) => p.key === r.from) || !participants.some((p) => p.key === r.to),
      )
    )
      return report('Each link needs two different participants.')
    const validated = diagram.safeParse({ participants, relations, kind: mode, ...origin })
    if (!validated.success) return report('Check participant names, links and coordinates.')
    if (send([{ edit: 'insertDiagram', ...validated.data }], 'Insert diagram', since)) close()
  }
  const formats = [...(flow ? ['flowchart LR, TB or TD'] : []), ...(models ? ['classDiagram', 'erDiagram'] : [])]
  return (
    <form
      aria-label="Diagram"
      className="ao-board-diagrams"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <div className="ao-board-diagram-row">
        <label>
          Diagram type
          <select
            aria-label="Diagram type"
            className="ao-input"
            value={mode}
            onChange={(e) => {
              setMode(e.currentTarget.value)
              report('')
            }}
          >
            {flow || models ? <option value="mermaid">Mermaid</option> : null}
            {typed ? (
              <>
                <option value="class">UML class</option>
                <option value="er">Entity relationship</option>
                <option value="sequence">Sequence</option>
              </>
            ) : null}
          </select>
        </label>
        <label>
          Diagram X
          <input
            type="number"
            className="ao-input"
            value={x}
            step="any"
            required
            onChange={(e) => setX(e.currentTarget.value)}
          />
        </label>
        <label>
          Diagram Y
          <input
            type="number"
            className="ao-input"
            value={y}
            step="any"
            required
            onChange={(e) => setY(e.currentTarget.value)}
          />
        </label>
      </div>
      {mode === 'mermaid' ? (
        <>
          <label>
            Mermaid source
            <textarea
              className="ao-input"
              rows={5}
              required
              maxLength={131072}
              value={source}
              onChange={(e) => write(e.currentTarget.value)}
              placeholder={flow ? 'flowchart LR; A[Draft] --> B{Ready}' : 'classDiagram; Base <|-- Child'}
            />
          </label>
          <span>Supported formats · {formats.join(' · ')}</span>
        </>
      ) : (
        <>
          <div className="ao-board-diagram-row">
            {people.map((name, index) => (
              <label key={index}>
                Participant {index + 1}
                <input
                  className="ao-input"
                  required
                  maxLength={32767}
                  value={name}
                  onChange={(e) => change(people.with(index, e.currentTarget.value))}
                />
              </label>
            ))}
            <button
              className="ao-press"
              type="button"
              disabled={people.length >= 1000}
              onClick={() => change([...people, ''])}
            >
              Add participant
            </button>
            <button
              className="ao-press"
              type="button"
              disabled={
                people.length <= 1 ||
                links.some((row) => row.from === 'p' + String(people.length) || row.to === 'p' + String(people.length))
              }
              onClick={() => change(people.slice(0, -1))}
            >
              Remove last participant
            </button>
          </div>
          {links.map((row, index) => {
            const patch = (fields: Partial<typeof row>) => update(links.with(index, { ...row, ...fields }))
            const select = (end: 'from' | 'to') => (
              <label>
                Link {end} {index + 1}
                <select
                  aria-label={'Link ' + end + ' ' + String(index + 1)}
                  className="ao-input"
                  value={row[end]}
                  onChange={(e) => patch({ [end]: e.currentTarget.value })}
                >
                  {people.map((name, i) => (
                    <option key={i} value={'p' + String(i + 1)}>
                      {String(i + 1) + ' · ' + name}
                    </option>
                  ))}
                </select>
              </label>
            )
            const count = (end: 'start' | 'end') => (
              <label>
                Count at {end} {index + 1}
                <select
                  aria-label={'Count at ' + end + ' ' + String(index + 1)}
                  className="ao-input"
                  value={row[end]}
                  onChange={(e) => patch({ [end]: e.currentTarget.value })}
                >
                  {cardinality.options.map((value) => (
                    <option key={value} value={value}>
                      {counts[value]}
                    </option>
                  ))}
                </select>
              </label>
            )
            return (
              <div key={index} className="ao-board-diagram-row">
                {select('from')}
                {mode === 'er' ? count('start') : null}
                {select('to')}
                {mode === 'er' ? count('end') : null}
                {mode === 'class' ? (
                  <label>
                    Relationship {index + 1}
                    <select
                      aria-label={'Relationship ' + String(index + 1)}
                      className="ao-input"
                      value={row.kind}
                      onChange={(e) => patch({ kind: e.currentTarget.value })}
                    >
                      <option value="association">Association</option>
                      <option value="inheritance">Inheritance</option>
                    </select>
                  </label>
                ) : null}
                <label>
                  Link label {index + 1}
                  <input
                    className="ao-input"
                    maxLength={32767}
                    value={row.label}
                    onChange={(e) => patch({ label: e.currentTarget.value })}
                  />
                </label>
                <button type="button" className="ao-press" onClick={() => update(links.toSpliced(index, 1))}>
                  Remove link {index + 1}
                </button>
              </div>
            )
          })}
          <div>
            <button
              type="button"
              className="ao-press"
              disabled={people.length < 2 || links.length >= 1000}
              onClick={() => update([...links, link()])}
            >
              Add link
            </button>
          </div>
        </>
      )}
      {error !== '' ? <span role="alert">{error}</span> : null}
      <div className="ao-board-diagram-row">
        {since !== revision ? (
          <>
            <span>The Board changed. Check your placement before inserting.</span>
            <button type="button" className="ao-press" onClick={refresh}>
              Use current revision
            </button>
          </>
        ) : null}
        <button type="submit" className="ao-press" data-look="main" disabled={since !== revision}>
          Insert diagram
        </button>
        <button type="button" className="ao-press" onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  )
}
