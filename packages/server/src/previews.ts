import { setImmediate } from 'node:timers/promises'
import type { Sql } from '@agent-kit/database'
import { isRefusal, preview, wordsOn } from '@agent-whiteboard/engine'
import type { Boards } from './boards.ts'
import type { Actor } from './rules/people.ts'

/**
 * A small picture and the words of each board, for the list and for search.
 * They are made when somebody asks and the board has changed since, so editing pays nothing for them.
 */
export class Previews {
  readonly #db: Sql
  readonly #boards: Boards
  constructor(db: Sql, boards: Boards) {
    this.#db = db
    this.#boards = boards
  }
  /** Two people can ask at once. Then it is made twice, and the newer one stays. */
  async #make(board: string, revision: number): Promise<void> {
    const now = await this.#boards.at(board, revision)
    if (isRefusal(now)) return
    const words = wordsOn(now.reader).join('\n')
    // Nothing is kept of a board that was deleted forever meanwhile.
    await this.#db.run(
      `INSERT INTO previews (board, revision, preview, words, searched)
       SELECT id, $2, $3, $4, $5 FROM boards WHERE id = $1 FOR KEY SHARE
       ON CONFLICT (board) DO UPDATE SET revision = excluded.revision, preview = excluded.preview,
         words = excluded.words, searched = excluded.searched
       WHERE previews.revision < excluded.revision`,
      [board, revision, preview(now.reader), words, words.toLowerCase()],
    )
  }
  /** Callers have checked access. */
  async preview(board: string, revision: number): Promise<string> {
    const made = () =>
      this.#db.one<{ preview: string }>('SELECT preview FROM previews WHERE board = $1 AND revision >= $2', [
        ...[board, revision],
      ])
    const before = await made()
    if (before !== undefined) return before.preview
    await this.#make(board, revision)
    return (await made())?.preview ?? ''
  }
  /** The boards of this person that have every word in their title or somewhere on them, and where. */
  async search(actor: Actor, text: string): Promise<readonly { readonly id: string; readonly found?: string }[]> {
    const terms = text.toLowerCase().split(/\s+/).filter(Boolean)
    if (terms.length === 0) return []
    const all = await this.#boards.list(actor),
      made = await this.#db.all<{ board: string; revision: number }>(
        'SELECT board, revision FROM previews WHERE board = ANY($1)',
        [all.map(({ id }) => id)],
      ),
      revisions = new Map(made.map(({ board, revision }) => [board, revision]))
    // The first search after an update reads every board. Others get their turn in between.
    for (const { id, revision } of all)
      if ((revisions.get(id) ?? -1) < revision) {
        await this.#make(id, revision)
        await setImmediate()
      }
    // What a title has need not be on the board as well.
    const missing = new Map(
        all.map(({ id, title }) => [id, terms.filter((term) => !title.toLowerCase().includes(term))]),
      ),
      asked = [...missing].flatMap(([id, others]) => others.map((term) => [id, term] as const))
    const rows = await this.#db.all<{ board: string; words: string }>(
        `SELECT p.board, p.words FROM previews p
         JOIN unnest($1::text[], $2::text[]) AS asked (board, term) ON asked.board = p.board
         GROUP BY p.board HAVING bool_and(strpos(p.searched, asked.term) > 0)`,
        [asked.map(([id]) => id), asked.map(([, term]) => term)],
      ),
      words = new Map(rows.map((row) => [row.board, row.words]))
    return [...missing].flatMap(([id, others]) => {
      const found = words.get(id)
      if (others.length === 0) return [{ id }]
      return found === undefined ? [] : [{ id, found: bestLine(found, others) }]
    })
  }
}
/** The text that has the most of the words, cut to what is around the first of them. */
function bestLine(words: string, terms: readonly string[]): string {
  let best = '',
    most = 0
  for (const line of words.split('\n')) {
    const lower = line.toLowerCase(),
      count = terms.filter((term) => lower.includes(term)).length
    if (count > most) {
      best = line
      most = count
    }
  }
  const at = Math.max(0, Math.min(...terms.map((term) => best.toLowerCase().indexOf(term)).filter((i) => i >= 0)) - 30)
  return `${at > 0 ? '…' : ''}${best.slice(at, at + 100)}${best.length > at + 100 ? '…' : ''}`
}
