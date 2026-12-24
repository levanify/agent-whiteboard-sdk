import { Press, phrase } from '@agent-whiteboard/react'
import { type ReactNode, useState } from 'react'
import type { Change } from './board-card.tsx'
import type { Folder } from './server.ts'

/** Everything, the starred boards, or the ID of a folder. */
export type Shelf = string
/** Folders are how one person sorts their own list. They change nothing for anybody else. */
export function Folders({
  folders,
  shelf,
  choose,
  change,
}: {
  readonly folders: readonly Folder[]
  readonly shelf: Shelf
  readonly choose: (shelf: Shelf) => void
  readonly change: Change
}): ReactNode {
  const [asks, setAsks] = useState<'new' | 'rename'>()
  const chosen = folders.find((folder) => folder.id === shelf)
  const name = (value: string) => {
    setAsks(undefined)
    const next = value.trim()
    if (next === '' || next === chosen?.name) return
    if (asks === 'new') void change('POST', '/api/folders', { name: next })
    else void change('PATCH', `/api/folders/${shelf}`, { name: next })
  }
  return (
    <nav className="aw-row aw-folders" aria-label={phrase('Folders')}>
      <Press says={phrase('All boards')} on={shelf === 'all'} onPress={() => choose('all')} />
      <Press icon="star" says={phrase('Starred')} on={shelf === 'starred'} onPress={() => choose('starred')} />
      {folders.map(({ id, name }) => (
        <Press key={id} icon="folder" says={name} on={shelf === id} onPress={() => choose(id)} />
      ))}
      {asks === undefined ? (
        <Press icon="plus" says={phrase('New folder')} onPress={() => setAsks('new')} />
      ) : (
        <input
          key={asks}
          className="ao-input"
          aria-label={phrase('Name of the folder')}
          placeholder={phrase('Name of the folder')}
          maxLength={120}
          defaultValue={asks === 'rename' ? chosen?.name : ''}
          autoFocus
          onBlur={(event) => name(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Enter') event.currentTarget.blur()
            if (event.key === 'Escape') {
              event.currentTarget.value = ''
              setAsks(undefined)
            }
          }}
        />
      )}
      {chosen === undefined ? null : (
        <>
          <span className="ao-spread" />
          <Press says={phrase('Rename folder')} onPress={() => setAsks('rename')} />
          <Press
            says={phrase('Remove folder')}
            onPress={() => {
              choose('all')
              void change('DELETE', `/api/folders/${chosen.id}`)
            }}
          />
        </>
      )}
    </nav>
  )
}
