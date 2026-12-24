import { IconPress, Press, phrase } from '@agent-whiteboard/react'
import { type FocusEvent, type KeyboardEvent, type MouseEvent, type ReactNode, useState } from 'react'
import { when } from './parts.tsx'
import type { Folder, Listed } from './server.ts'

export type Change = (method: string, path: string, body?: unknown) => Promise<void>
/** One board in the list: what it looks like, its name and what can be done with it. */
export function BoardCard({
  board: { id, title, updated, revision, role, starred, folder },
  folders,
  found,
  canRename,
  change,
  throwAway,
}: {
  readonly board: Listed
  readonly folders: readonly Folder[]
  readonly found: string | undefined
  readonly canRename: boolean
  readonly change: Change
  readonly throwAway: () => void
}): ReactNode {
  const [isNaming, setNaming] = useState(false)
  const path = `/api/boards/${id}`
  const rename = (next: string) => {
    setNaming(false)
    if (next.trim() !== '' && next.trim() !== title) void change('PATCH', path, { title: next.trim() })
  }
  return (
    <li>
      <a href={`#${id}`} tabIndex={-1} aria-label={phrase('Open {title}', { title })}>
        <img src={`${path}/preview.svg?revision=${revision}`} alt="" loading="lazy" width={320} height={180} />
      </a>
      <div className="aw-row">
        <span className="aw-card-name">
          {isNaming ? (
            <input
              className="ao-input"
              aria-label={phrase('Name of the board')}
              defaultValue={title}
              maxLength={200}
              autoFocus
              onFocus={(event) => event.currentTarget.select()}
              onBlur={(event) => rename(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return
                if (event.key === 'Enter') event.currentTarget.blur()
                if (event.key === 'Escape') {
                  event.currentTarget.value = title
                  setNaming(false)
                }
              }}
            />
          ) : (
            <a href={`#${id}`} title={title}>
              <b>{title}</b>
            </a>
          )}
          <span>
            {when(updated)}
            {role === 'owner' ? '' : ` · ${role}`}
          </span>
        </span>
        <IconPress
          icon="star"
          says={phrase('Star {title}', { title })}
          on={starred}
          onPress={() => void change('PUT', `${path}/filed`, { starred: !starred })}
        />
        <details
          className="aw-menu"
          name="board"
          onBlur={closeWhenLeft}
          onClick={closeWhenDone}
          onKeyDown={closeWithEscape}
        >
          <summary className="ao-press" aria-label={phrase('More for {title}', { title })}>
            •••
          </summary>
          <div>
            {canRename ? <Press says={phrase('Rename')} onPress={() => setNaming(true)} /> : null}
            <Press
              says={phrase('Duplicate')}
              onPress={() => void change('POST', `${path}/duplicate`, { title: `${title} (copy)`.slice(-200) })}
            />
            {folders.length === 0 ? null : (
              <label className="ao-field">
                {phrase('Folder')}
                <select
                  className="ao-input"
                  value={folder ?? ''}
                  onChange={(event) =>
                    void change('PUT', `${path}/filed`, { folder: event.currentTarget.value || null })
                  }
                >
                  <option value="">{phrase('None')}</option>
                  {folders.map((one) => (
                    <option key={one.id} value={one.id}>
                      {one.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {role === 'owner' ? <Press says={phrase('Move to trash')} onPress={throwAway} /> : null}
          </div>
        </details>
      </div>
      {found === undefined ? null : <p className="aw-found">{found}</p>}
    </li>
  )
}
const closeWhenLeft = (event: FocusEvent<HTMLDetailsElement>): void => {
  if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
}
const closeWithEscape = (event: KeyboardEvent<HTMLDetailsElement>): void => {
  if (event.key !== 'Escape' || !event.currentTarget.open) return
  event.currentTarget.querySelector('summary')?.focus()
  event.currentTarget.open = false
}
const closeWhenDone = (event: MouseEvent<HTMLDetailsElement>): void => {
  if (event.target instanceof HTMLButtonElement) event.currentTarget.open = false
}
