import type { AboutCopy } from '@agent-whiteboard/react'
import { phrase } from '@agent-whiteboard/react'
import type { ReactNode } from 'react'
import { when } from './parts.tsx'

const idOf = ({ address }: AboutCopy): string => address.slice(address.lastIndexOf('/') + 1)
/** Stands in for the list of boards without a connection. */
export function KeptBoards({
  boards,
  again,
}: {
  readonly boards: readonly AboutCopy[]
  readonly again: () => void
}): ReactNode {
  return (
    <main className="ao aw-door">
      <h1>Agent Whiteboard</h1>
      <p role="alert">
        {phrase(
          'There is no connection to the server. You can go on with the boards that you opened in this browser before. What you change is sent when there is a connection again.',
        )}
      </p>
      <ul className="aw-kept" aria-label={phrase('Boards in this browser')}>
        {boards
          .toSorted((a, b) => b.at.localeCompare(a.at))
          .map((board) => (
            <li key={board.address}>
              <a href={`#${idOf(board)}`}>{board.title}</a>
              <span className="ao-quiet">{phrase('As it was at {at}', { at: when(board.at) })}</span>
            </li>
          ))}
      </ul>
      <button type="button" className="ao-press" data-look="main" onClick={again}>
        {phrase('Try again')}
      </button>
    </main>
  )
}
