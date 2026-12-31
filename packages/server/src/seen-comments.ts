import type { Boards } from './boards.ts'
import type { Actor } from './rules/people.ts'

/** Which comments and replies each person has seen. It is theirs alone, and grants nothing. */
export class SeenComments {
  readonly #boards: Boards
  constructor(boards: Boards) {
    this.#boards = boards
  }
  /** Adds these to what the person has seen, and gives all of them that are still there. */
  mark(actor: Actor, board: string, ids: readonly string[] = []) {
    return this.#boards.open(actor, board, 'viewer', async ({ sql, held }) => {
      const { id: person } = actor.person,
        row = await sql.one<{ ids: string }>('SELECT ids FROM seen_comments WHERE person = $1 AND board = $2', [
          ...[person, board],
        ]),
        before: readonly string[] = row === undefined ? [] : JSON.parse(row.ids),
        known = new Set([...before, ...ids]),
        seen = held.file.reader.margin.comments
          .flatMap((comment) => [comment, ...comment.replies])
          .map(({ id }) => String(id))
          .filter((id) => known.has(id))
      if (ids.length > 0)
        await sql.run(
          `INSERT INTO seen_comments (person, board, ids) VALUES ($1, $2, $3)
           ON CONFLICT (person, board) DO UPDATE SET ids = excluded.ids`,
          [person, board, JSON.stringify(seen)],
        )
      return { ids: seen }
    })
  }
}
