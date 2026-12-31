import { cardinality, counts, mermaidKinds } from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'
import { useModel } from '../controls/hooks/use-model.ts'
import { phrase } from '../language/phrase.ts'
import { type Aim, byPointer, readied } from './aiming.ts'
import type { Box } from './chosen.ts'
import {
  begin,
  canAddLink,
  canAddPerson,
  canRemovePerson,
  keyOf,
  type Link,
  type Message,
  update,
} from './diagram-model.ts'
import type { Controls } from './frame-properties.tsx'
import type { inFreeRoom } from './free-room.ts'

interface Input extends Controls {
  readonly center: { readonly x: number; readonly y: number }
  readonly frames: Parameters<typeof inFreeRoom>[2]
  /** Moves the board so that a box is in the middle. */
  readonly look: (box: Box) => void
  /** Lets a person point to the place. */
  readonly aim: Aim
  readonly close: () => void
}

interface Row {
  readonly row: Link
  readonly index: number
  readonly people: readonly string[]
  readonly mode: string
  /** Without a link it goes away. */
  readonly change: (row: Link | undefined) => void
}
function Ends({
  says,
  value,
  pick,
  children,
}: {
  readonly says: string
  readonly value: string
  readonly pick: (value: string) => void
  readonly children: ReactNode
}): ReactNode {
  return (
    <label>
      {says}
      <select aria-label={says} className="ao-input" value={value} onChange={(e) => pick(e.currentTarget.value)}>
        {children}
      </select>
    </label>
  )
}
function LinkRow({ row, index, people, mode, change }: Row): ReactNode {
  const all = people.map((name, i) => (
    <option key={i} value={keyOf(i)}>
      {String(i + 1) + ' · ' + name}
    </option>
  ))
  const counted = cardinality.literals.map((value) => (
    <option key={value} value={value}>
      {counts[value]}
    </option>
  ))
  const nth = String(index + 1)
  return (
    <div className="ao-board-diagram-row">
      <Ends says={phrase('Link from {nth}', { nth })} value={row.from} pick={(from) => change({ ...row, from })}>
        {all}
      </Ends>
      {mode === 'er' ? (
        <Ends
          says={phrase('Count at start {nth}', { nth })}
          value={row.start}
          pick={(start) => change({ ...row, start })}
        >
          {counted}
        </Ends>
      ) : null}
      <Ends says={phrase('Link to {nth}', { nth })} value={row.to} pick={(to) => change({ ...row, to })}>
        {all}
      </Ends>
      {mode === 'er' ? (
        <Ends says={phrase('Count at end {nth}', { nth })} value={row.end} pick={(end) => change({ ...row, end })}>
          {counted}
        </Ends>
      ) : null}
      {mode === 'class' ? (
        <Ends says={phrase('Relationship {nth}', { nth })} value={row.kind} pick={(kind) => change({ ...row, kind })}>
          <option value="association">{phrase('Association')}</option>
          <option value="inheritance">{phrase('Inheritance')}</option>
          <option value="realization">{phrase('Realization')}</option>
          <option value="composition">{phrase('Composition')}</option>
          <option value="aggregation">{phrase('Aggregation')}</option>
          <option value="dependency">{phrase('Dependency')}</option>
          <option value="link">{phrase('Link')}</option>
        </Ends>
      ) : null}
      <label>
        {phrase('Link label {nth}', { nth })}
        <input
          className="ao-input"
          maxLength={32767}
          value={row.label}
          onChange={(e) => change({ ...row, label: e.currentTarget.value })}
        />
      </label>
      <button type="button" className="ao-press" onClick={() => change(undefined)}>
        {phrase('Remove link {nth}', { nth })}
      </button>
    </div>
  )
}
export function AddDiagram({ center, frames, look, can, send, aim, close }: Input): ReactNode {
  const mermaid = can('importDiagram'),
    typed = can('insertDiagram')
  const [model, change] = useModel(() => begin(mermaid ? 'mermaid' : 'class'), update)
  const { mode, source, people, links, error, leftOut } = model
  const dispatch = (message: Message) => {
    for (const { step, says, missing, isPointed } of change(message)) {
      const ready = readied(phrase('Diagram'), says, step, { center, frames, send, look })
      // The board says why it does not take one.
      if (ready === undefined) return void send([step], says)
      // Somebody who has something to read here cannot point at the board as well.
      if (isPointed && missing === undefined) aim(ready)
      else if (!ready.middle()) return
      if (missing === undefined) close()
      else dispatch({ _tag: 'Arrived', leftOut: missing })
    }
  }
  if (leftOut !== undefined)
    return (
      <div className="ao-board-diagrams">
        <p role="status">{leftOut}</p>
        <div className="ao-board-diagram-row">
          <button type="button" className="ao-press" data-look="main" onClick={close}>
            {phrase('Close')}
          </button>
        </div>
      </div>
    )
  return (
    <form
      aria-label={phrase('Diagram')}
      className="ao-board-diagrams"
      onSubmit={(event) => {
        event.preventDefault()
        dispatch({ _tag: 'Submitted', isPointed: false })
      }}
    >
      <div className="ao-board-diagram-row">
        <label>
          {phrase('Diagram type')}
          <select
            aria-label={phrase('Diagram type')}
            className="ao-input"
            value={mode}
            onChange={(e) => dispatch({ _tag: 'ModePicked', mode: e.currentTarget.value })}
          >
            {mermaid ? <option value="mermaid">Mermaid</option> : null}
            {typed ? (
              <>
                <option value="class">{phrase('UML class')}</option>
                <option value="er">{phrase('Entity relationship')}</option>
                <option value="sequence">{phrase('Sequence')}</option>
              </>
            ) : null}
          </select>
        </label>
      </div>
      {mode === 'mermaid' ? (
        <>
          <label>
            {phrase('Mermaid source')}
            <textarea
              className="ao-input"
              rows={5}
              required
              maxLength={131072}
              value={source}
              onChange={(e) => dispatch({ _tag: 'SourceWritten', source: e.currentTarget.value })}
              placeholder="flowchart LR; A[Draft] --> B{Ready}"
            />
          </label>
          <span>{phrase('Supported formats · {formats}', { formats: mermaidKinds.join(' · ') })}</span>
        </>
      ) : (
        <>
          <div className="ao-board-diagram-row">
            {people.map((name, index) => (
              <label key={index}>
                {phrase('Participant {index}', { index: index + 1 })}
                <input
                  className="ao-input"
                  required
                  maxLength={32767}
                  value={name}
                  onChange={(e) => dispatch({ _tag: 'PersonWritten', index, name: e.currentTarget.value })}
                />
              </label>
            ))}
            <button
              className="ao-press"
              type="button"
              disabled={!canAddPerson(model)}
              onClick={() => dispatch({ _tag: 'PersonAdded' })}
            >
              {phrase('Add participant')}
            </button>
            <button
              className="ao-press"
              type="button"
              disabled={!canRemovePerson(model)}
              onClick={() => dispatch({ _tag: 'PersonRemoved' })}
            >
              {phrase('Remove last participant')}
            </button>
          </div>
          {links.map((row, index) => (
            <LinkRow
              key={index}
              row={row}
              index={index}
              people={people}
              mode={mode}
              change={(link) => dispatch({ _tag: 'LinkChanged', index, link })}
            />
          ))}
          <div>
            <button
              type="button"
              className="ao-press"
              disabled={!canAddLink(model)}
              onClick={() => dispatch({ _tag: 'LinkAdded' })}
            >
              {phrase('Add link')}
            </button>
          </div>
        </>
      )}
      {error !== '' ? (
        <p role="alert" className="ao-wrong">
          {error}
        </p>
      ) : null}
      <div className="ao-board-diagram-row">
        <button
          type="submit"
          className="ao-press"
          data-look="main"
          onClick={(event) => {
            if (!byPointer(event)) return
            event.preventDefault()
            if (event.currentTarget.form?.reportValidity() === true) dispatch({ _tag: 'Submitted', isPointed: true })
          }}
        >
          {phrase('Insert diagram')}
        </button>
        <button type="button" className="ao-press" onClick={close}>
          {phrase('Cancel')}
        </button>
      </div>
    </form>
  )
}
