import { type Connector, framesOf } from '@agent-whiteboard/engine'
import { type KeyboardEvent, type MouseEvent, type ReactNode, useId, useState } from 'react'
import { bringIn, useRowsInSight } from '../controls/hooks/rows-in-sight.ts'
import { Icon, type IconName } from '../controls/icon.tsx'
import { Press } from '../controls/press.tsx'
import { phrase } from '../language/phrase.ts'
import { hiding, locking } from './changes.ts'
import type { Chosen } from './chosen.ts'
import { roughLines } from './drawn-line.tsx'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import type { Tab } from './properties.tsx'
import { Slides } from './slides.tsx'
import type { Telling } from './telling.ts'
import { aboveOf, type Row, rowsOf } from './tree.ts'

const tall = 28
const isPlain = (event: KeyboardEvent): boolean => !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
const nameLimit = 32767
interface Input extends Controls {
  readonly frames: readonly WorldFrame[]
  readonly edges: readonly Connector[]
  readonly blocked: ReadonlySet<string>
  /** The one thing that is chosen, and all of them. */
  readonly chosen: string | undefined
  readonly all: Chosen
  readonly select: (id: string | undefined, recenter?: boolean) => void
  readonly toggle: (id: string) => void
  readonly tell: Telling
}
export function Outline(props: Input & { readonly tab: Tab; readonly show: (tab: Tab) => void }): ReactNode {
  const { tab, show } = props
  return (
    <section className="ao-outline" aria-label={phrase('Outline')}>
      <div className="ao-sides" role="group" aria-label={phrase('What to list')}>
        <Press says={phrase('All')} on={tab === 'outline'} onPress={() => show('outline')} />
        <Press says={phrase('Slides')} on={tab === 'slides'} onPress={() => show('slides')} />
      </div>
      {props.frames.length === 0 && props.edges.length === 0 ? (
        <p className="ao-empty">{phrase('What is on the board is listed here.')}</p>
      ) : tab === 'slides' ? (
        <Slides {...props} />
      ) : (
        <Tree {...props} />
      )}
    </section>
  )
}

function Tree({ frames, edges, blocked, chosen, all, select, toggle, tell, can, send }: Input): ReactNode {
  const [folded, setFolded] = useState<{ readonly open: ReadonlySet<string>; readonly chosen: string | undefined }>({
    open: new Set(),
    chosen: undefined,
  })
  const [renaming, rename] = useState<string>()
  /** The row that the keys are on while several are chosen. */
  const [cursor, setCursor] = useState<string>()
  const tree = useId()
  const { ref, first, end } = useRowsInSight(tall)
  // What is chosen on the board shows here, until somebody folds it away.
  const above = chosen === undefined || folded.chosen === chosen ? [] : aboveOf(frames, chosen)
  const open = above.length === 0 ? folded.open : new Set([...folded.open, ...above])
  const loose = edges.filter((edge) => framesOf(edge).length < 2),
    rows = rowsOf(frames, open, roughLines(loose, frames)),
    on = chosen ?? cursor,
    at = rows.findIndex((row) => row.id === on)
  const fold = (id: string, isOpen: boolean): void => {
    const next = new Set(open)
    if (isOpen) next.add(id)
    else next.delete(id)
    setFolded({ open: next, chosen })
  }
  const isFixed = (frame: WorldFrame) => frame.locked || blocked.has(frame.id)
  const mayRename = ({ id, frame }: Row): boolean => {
    if (frame !== undefined) return can('renameFrame') && !isFixed(frame)
    const ends: readonly string[] = edges.filter((edge) => edge.id === id).flatMap(framesOf)
    return can('labelConnector') && !frames.some((one) => ends.includes(one.id) && isFixed(one))
  }
  const press = (event: KeyboardEvent): void => {
    if (event.target instanceof HTMLInputElement) return
    const row = rows[at]
    const to = (next: Row | undefined) => {
      if (next === undefined) return
      setCursor(next.id)
      // With Shift one more is chosen, and with Ctrl or Cmd only the place in the list changes.
      if (event.shiftKey) {
        if (!all.has(next.id)) toggle(next.id)
      } else if (!event.ctrlKey && !event.metaKey) select(next.id, true)
    }
    if (event.key === ' ' && row !== undefined) {
      setCursor(row.id)
      toggle(row.id)
    } else if (event.key === 'ArrowDown') to(rows[at + 1])
    else if (event.key === 'ArrowUp') to(rows[Math.max(0, at - 1)])
    else if (event.key === 'Home') to(rows[0])
    else if (event.key === 'End') to(rows.at(-1))
    else if (row === undefined) return
    else if (event.key === 'ArrowRight' && row.isOpen !== undefined)
      if (row.isOpen) to(rows[at + 1])
      else fold(row.id, true)
    else if (event.key === 'ArrowLeft')
      if (row.isOpen === true) fold(row.id, false)
      else to(rows.findLast((one, index) => index < at && one.depth < row.depth))
    else if (event.key === 'F2' && mayRename(row)) rename(row.id)
    else if (event.key.toLowerCase() === 'l' && isPlain(event) && row.frame && !blocked.has(row.id) && can('lockFrame'))
      send(locking([row.frame], !row.frame.locked), row.frame.locked ? 'Unlock' : 'Lock')
    else if (event.key.toLowerCase() === 'h' && isPlain(event) && row.frame && !isFixed(row.frame) && can('hideFrame'))
      send(hiding([row.frame], row.frame.hidden !== true), 'Change presentation visibility')
    else return
    event.preventDefault()
    event.stopPropagation()
  }
  const rowAt = ({ target }: MouseEvent): Row | undefined => {
    const id = (target as Element).closest('[role="treeitem"]')?.id
    return rows.find((row) => `${tree}-${row.id}` === id)
  }
  return (
    <div
      ref={ref}
      className="ao-tree"
      role="tree"
      aria-label={phrase('On the board')}
      aria-multiselectable="true"
      tabIndex={0}
      aria-activedescendant={at < 0 ? undefined : `${tree}-${on}`}
      onKeyDown={press}
      onClick={(event) => {
        const row = rowAt(event)
        if (row === undefined) return
        if (event.shiftKey || event.metaKey || event.ctrlKey) toggle(row.id)
        else select(row.id, true)
      }}
      onDoubleClick={(event) => {
        const row = rowAt(event)
        if (row !== undefined && mayRename(row)) rename(row.id)
      }}
    >
      <div style={{ height: rows.length * tall }}>
        {at < 0 ? null : (
          <span
            key={on}
            ref={bringIn}
            aria-hidden="true"
            className="ao-row-place"
            style={{ top: at * tall, height: tall }}
          />
        )}
        {rows.slice(first, end).map(({ id, frame, label, name, depth, place, among, isOpen }, index) => {
          const line = frame === undefined ? edges.find((edge) => edge.id === id) : undefined,
            told =
              frame === undefined ? { name: line === undefined ? name : tell.line(line), about: '' } : tell.frame(frame)
          return (
            <div
              key={id}
              id={`${tree}-${id}`}
              className="ao-tree-row"
              role="treeitem"
              tabIndex={-1}
              aria-level={depth + 1}
              aria-setsize={among}
              aria-posinset={place}
              aria-label={told.name}
              aria-description={told.about === '' ? undefined : told.about}
              data-on={id === on ? 'yes' : undefined}
              aria-expanded={isOpen}
              aria-selected={all.has(id)}
              data-hidden={frame?.hidden === true ? 'yes' : undefined}
              style={{ top: (first + index) * tall, height: tall, paddingInlineStart: 8 + depth * 14 }}
            >
              {isOpen === undefined ? (
                <span className="ao-tree-fold" />
              ) : (
                <button
                  type="button"
                  className="ao-tree-fold"
                  tabIndex={-1}
                  aria-hidden="true"
                  onClick={(event) => {
                    event.stopPropagation()
                    fold(id, !isOpen)
                  }}
                >
                  <Icon name={isOpen ? 'down' : 'right'} />
                </button>
              )}
              {renaming === id ? (
                <Name
                  label={label}
                  done={(next) => {
                    rename(undefined)
                    if (next === label) return
                    if (frame === undefined) send([{ edit: 'labelConnector', id, label: next }], 'Write on a line')
                    else send([{ edit: 'renameFrame', id, label: next }], 'Rename frame')
                  }}
                />
              ) : (
                <span className="ao-tree-name" title={name} data-own={label.trim() === '' ? 'no' : undefined}>
                  {name}
                </span>
              )}
              {frame === undefined ? null : (
                <>
                  {can('hideFrame') && !isFixed(frame) ? (
                    <Mark
                      icon={frame.hidden === true ? 'eyeOff' : 'eye'}
                      says={frame.hidden === true ? phrase('Show in presentation') : phrase('Hide in presentation')}
                      isOn={frame.hidden === true}
                      press={() => send(hiding([frame], frame.hidden !== true), 'Change presentation visibility')}
                    />
                  ) : null}
                  {can('lockFrame') && !blocked.has(frame.id) ? (
                    <Mark
                      icon="lock"
                      says={frame.locked ? phrase('Unlock') : phrase('Lock')}
                      isOn={frame.locked}
                      press={() => send(locking([frame], !frame.locked), frame.locked ? 'Unlock' : 'Lock')}
                    />
                  ) : null}
                </>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** For the pointer, as the row is one stop for the keys. Those lock and hide what is chosen, with L and H. */
function Mark(props: {
  readonly icon: IconName
  readonly says: string
  readonly isOn: boolean
  readonly press: () => void
}): ReactNode {
  return (
    <button
      type="button"
      className="ao-tree-mark"
      tabIndex={-1}
      aria-hidden="true"
      title={props.says}
      data-on={props.isOn ? 'yes' : undefined}
      onClick={(event) => {
        event.stopPropagation()
        props.press()
      }}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <Icon name={props.icon} />
    </button>
  )
}

function Name({ label, done }: { readonly label: string; readonly done: (label: string) => void }): ReactNode {
  return (
    <input
      autoFocus
      className="ao-input"
      aria-label={phrase('Name')}
      defaultValue={label}
      maxLength={nameLimit}
      onFocus={(event) => event.currentTarget.select()}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onBlur={(event) => done(event.currentTarget.value)}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.nativeEvent.isComposing) return
        if (event.key !== 'Escape' && event.key !== 'Enter') return
        event.preventDefault()
        if (event.key === 'Escape') event.currentTarget.value = label
        // Leaving the field is what finishes the name, and the keys go back to the list.
        event.currentTarget.closest<HTMLElement>('[role="tree"]')?.focus()
      }}
    />
  )
}
