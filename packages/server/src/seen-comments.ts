import { isRefusal } from '@agent-whiteboard/engine'
import type { Boards } from './boards.ts'
import type { Actor } from './people.ts'
import type { Store } from './store.ts'

/** Which comments and replies each person has seen. It is theirs alone, and grants nothing. */
export class SeenComments {
  readonly #store: Store
  readonly #boards: Boards
  constructor(store: Store, boards: Boards) {
    this.#store = store
    this.#boards = boards
  }
  /** Adds these to what the person has seen, and gives all of them that are still there. */
  mark(actor: Actor, board: string, ids: readonly string[] = []) {
    const { person } = actor,
      may = this.#boards.access(actor, board)
    if (isRefusal(may)) return may
    return this.#store.together(() => {
      const row = this.#store.one('SELECT ids FROM seen_comments WHERE person = ? AND board = ?', person.id, board),
        before: readonly string[] = row === undefined ? [] : JSON.parse(String(row['ids'])),
        known = new Set([...before, ...ids]),
        { comments } = this.#boards.read(board).reader.margin,
        seen = comments
          .flatMap((comment) => [comment, ...comment.replies])
          .map(({ id }) => String(id))
          .filter((id) => known.has(id))
      if (ids.length > 0)
        this.#store.run(
          'INSERT INTO seen_comments (person, board, ids) VALUES (?, ?, ?) ON CONFLICT (person, board) DO UPDATE SET ids = excluded.ids',
          ...[person.id, board, JSON.stringify(seen)],
        )
      return { ids: seen }
    })
  }
}
