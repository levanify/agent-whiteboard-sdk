import { type Difference, differences, isRefusal, type Refusal, refuse } from '@agent-whiteboard/engine'
import type { Boards } from './boards.ts'
import type { Actor } from './people.ts'
import type { Store } from './store.ts'

/** Names that people give to moments of a board, and what changed between two of them. */
export class Versions {
  readonly #store: Store
  readonly #boards: Boards
  constructor(store: Store, boards: Boards) {
    this.#store = store
    this.#boards = boards
  }
  /** Callers have checked access. */
  list(board: string) {
    return this.#store
      .all('SELECT revision, name, by_name, at FROM versions WHERE board = ? ORDER BY revision DESC', board)
      .map((row) => ({
        revision: Number(row['revision']),
        name: String(row['name']),
        byName: String(row['by_name']),
        at: String(row['at']),
      }))
  }
  /** Everybody who has changed the board. An agent counts apart from its person. */
  authors(board: string) {
    return this.#store
      .all(
        `SELECT by, content ->> '$.byName' AS byName, content ->> '$.via' AS via, COUNT(*) AS changes
         FROM changes WHERE board = ? GROUP BY 1, 2, 3 ORDER BY changes DESC`,
        board,
      )
      .map((row) => ({
        by: String(row['by']),
        byName: String(row['byName']),
        isAgent: row['via'] === 'agent',
        changes: Number(row['changes']),
      }))
  }
  /** A new name replaces the one before. Without a name the version is an ordinary moment again. */
  name(actor: Actor, board: string, revision: number, name: string): Refusal | undefined {
    const may = this.#boards.access(actor, board, 'editor')
    if (isRefusal(may)) return may
    if (revision > this.#boards.read(board).revision) return refuse('deleted', 'This board has no such version')
    if (name === '') this.#store.run('DELETE FROM versions WHERE board = ? AND revision = ?', board, revision)
    else
      this.#store.run(
        'INSERT OR REPLACE INTO versions (board, revision, name, by_name, at) VALUES (?, ?, ?, ?, ?)',
        board,
        revision,
        name,
        actor.shownAs,
        new Date().toISOString(),
      )
    return undefined
  }
  /** Callers have checked access. */
  differences(board: string, from: number, to: number): readonly Difference[] | Refusal {
    const before = this.#boards.at(board, from),
      after = this.#boards.at(board, to)
    if (isRefusal(before)) return before
    return isRefusal(after) ? after : differences(before.reader, after.reader)
  }
}
