import { Database, type DatabaseError } from '@agent-kit/database/effect'
import { preview, wordsOn } from '@agent-whiteboard/engine'
import { Context, Effect, Layer } from 'effect'
import type { Fails } from '../data/refusals.ts'
import { bestLine } from '../rules/best-line.ts'
import type { Actor } from '../rules/people.ts'
import { Boards } from './boards.ts'

export interface Found {
  readonly id: string
  readonly found?: string
}
/**
 * A small picture and the words of each board, for the list and for search.
 * They are made when somebody asks and the board has changed since, so editing pays nothing for them.
 */
export class Previews extends Context.Service<
  Previews,
  {
    /** Callers have checked access. */
    readonly preview: (board: string, revision: number) => Effect.Effect<string, Fails>
    /** The boards of this person that have every word in their title or somewhere on them, and where. */
    readonly search: (actor: Actor, text: string) => Effect.Effect<readonly Found[], Fails>
  }
>()('whiteboard/Previews') {
  static readonly layer = Layer.effect(
    Previews,
    Effect.gen(function* () {
      const db = yield* Database,
        boards = yield* Boards
      /** Two people can ask at once. Then it is made twice, and the newer one stays. */
      const make = Effect.fn('Previews.make')(
        function* (board: string, revision: number) {
          const now = yield* boards.at(board, revision),
            words = wordsOn(now.reader).join('\n')
          // Nothing is kept of a board that was deleted forever meanwhile.
          yield* db.run(
            `INSERT INTO previews (board, revision, preview, words, searched)
             SELECT id, $2, $3, $4, $5 FROM boards WHERE id = $1 FOR KEY SHARE
             ON CONFLICT (board) DO UPDATE SET revision = excluded.revision, preview = excluded.preview,
               words = excluded.words, searched = excluded.searched
             WHERE previews.revision < excluded.revision`,
            [board, revision, preview(now.reader), words, words.toLowerCase()],
          )
        },
        // A board that is gone has no picture.
        Effect.catchTags({ NotThere: () => Effect.void, Deleted: () => Effect.void }),
      )
      const made = (board: string, revision: number): Effect.Effect<{ preview: string } | undefined, DatabaseError> =>
        db.one<{ preview: string }>('SELECT preview FROM previews WHERE board = $1 AND revision >= $2', [
          ...[board, revision],
        ])
      return Previews.of({
        preview: Effect.fnUntraced(function* (board, revision) {
          const before = yield* made(board, revision)
          if (before !== undefined) return before.preview
          yield* make(board, revision)
          return (yield* made(board, revision))?.preview ?? ''
        }),
        search: Effect.fn('Previews.search')(function* (actor, text) {
          const terms = text.toLowerCase().split(/\s+/).filter(Boolean)
          if (terms.length === 0) return []
          const all = yield* boards.list(actor),
            there = yield* db.all<{ board: string; revision: number }>(
              'SELECT board, revision FROM previews WHERE board = ANY($1)',
              [all.map(({ id }) => id)],
            ),
            revisions = new Map(there.map(({ board, revision }) => [board, revision]))
          // The first search after an update reads every board. Others get their turn in between.
          for (const { id, revision } of all)
            if ((revisions.get(id) ?? -1) < revision) {
              yield* make(id, revision)
              yield* Effect.yieldNow
            }
          // What a title has need not be on the board as well.
          const missing = new Map(
              all.map(({ id, title }) => [id, terms.filter((term) => !title.toLowerCase().includes(term))]),
            ),
            asked = [...missing].flatMap(([id, others]) => others.map((term) => [id, term] as const))
          const rows = yield* db.all<{ board: string; words: string }>(
              `SELECT p.board, p.words FROM previews p
               JOIN unnest($1::text[], $2::text[]) AS asked (board, term) ON asked.board = p.board
               GROUP BY p.board HAVING bool_and(strpos(p.searched, asked.term) > 0)`,
              [asked.map(([id]) => id), asked.map(([, term]) => term)],
            ),
            words = new Map(rows.map((row) => [row.board, row.words]))
          return [...missing].flatMap(([id, others]): readonly Found[] => {
            const found = words.get(id)
            if (others.length === 0) return [{ id }]
            return found === undefined ? [] : [{ id, found: bestLine(found, others) }]
          })
        }),
      })
    }),
  )
}
