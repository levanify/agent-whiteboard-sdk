import type { Database } from '@agent-kit/database'
import {
  type FrameGroup,
  frameGroup,
  freshIds,
  groupOf,
  isRefusal,
  mustBe,
  type Refusal,
  refuse,
} from '@agent-whiteboard/engine'
import type { Boards } from './boards.ts'
import { type Actor, mayOnlyRead } from './rules/people.ts'
import { newId } from './rules/tokens.ts'

const mostTemplates = 200
const mostLetters = 4_000_000
const notThere = () => refuse('not_there', 'You have no such template')

/** The frames that people keep to use again. Only the person who kept them sees them. */
export class SavedTemplates {
  readonly #db: Database
  readonly #boards: Boards
  constructor(db: Database, boards: Boards) {
    this.#db = db
    this.#boards = boards
  }
  list({ person }: Actor) {
    return this.#db.all<{ id: string; title: string; created: string }>(
      'SELECT id, title, created FROM templates WHERE person = $1 ORDER BY created DESC, id',
      [person.id],
    )
  }
  async content({ person }: Actor, id: string): Promise<FrameGroup | Refusal> {
    const row = await this.#db.one<{ content: string }>('SELECT content FROM templates WHERE id = $1 AND person = $2', [
      id,
      person.id,
    ])
    return row === undefined ? notThere() : mustBe(frameGroup, JSON.parse(row.content))
  }
  /** Keeps frames of a board with all that is in them and the connectors between them. */
  async save(actor: Actor, board: string, frames: readonly string[], title: string): Promise<string | Refusal> {
    const may = await this.#boards.access(actor, board)
    if (isRefusal(may)) return may
    if (!actor.mayEdit) return refuse('not_allowed', mayOnlyRead)
    const group = groupOf((await this.#boards.read(board)).reader, frames)
    if (group === undefined) return refuse('deleted', 'Choose frames that are on the board')
    if (group.frames.length + group.connectors.length === 0)
      return refuse('invalid', 'Choose the frame that the line is attached to as well')
    const kept = freshIds(group, () => newId(''))
    if (isRefusal(kept)) return kept
    const content = JSON.stringify(kept)
    if (kept.frames.length > 1_000 || kept.connectors.length > 2_000 || content.length > mostLetters)
      return refuse('too_large', 'Keep less in one template: at most 1000 frames and 4 MB')
    const { id: person } = actor.person,
      id = newId('t_')
    return this.#db.transaction(
      async (sql) => {
        const has = await sql.one<{ count: number }>('SELECT count(*) FROM templates WHERE person = $1', [person])
        if ((has?.count ?? 0) >= mostTemplates)
          return refuse('invalid', `You can keep ${mostTemplates} templates. Delete one first`)
        await sql.run('INSERT INTO templates (id, person, title, content, created) VALUES ($1, $2, $3, $4, $5)', [
          ...[id, person, title, content, new Date().toISOString()],
        ])
        return id
      },
      { lock: `templates:${person}` },
    )
  }
  async delete(actor: Actor, id: string): Promise<Refusal | undefined> {
    if (!actor.mayEdit) return refuse('not_allowed', mayOnlyRead)
    const gone = await this.#db.run('DELETE FROM templates WHERE id = $1 AND person = $2', [id, actor.person.id])
    return gone === 0 ? notThere() : undefined
  }
}
