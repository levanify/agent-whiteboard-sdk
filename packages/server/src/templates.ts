import {
  type FrameGroup,
  frameGroup,
  freshIds,
  groupOf,
  isRefusal,
  type Refusal,
  refuse,
} from '@agent-whiteboard/engine'
import type { Boards } from './boards.ts'
import type { Actor } from './people.ts'
import type { Store } from './store.ts'
import { newId } from './tokens.ts'

const mostTemplates = 200
const mostLetters = 4_000_000
const notThere = () => refuse('not_there', 'You have no such template')

/** The frames that people keep to use again. Only the person who kept them sees them. */
export class SavedTemplates {
  readonly #store: Store
  readonly #boards: Boards
  constructor(store: Store, boards: Boards) {
    this.#store = store
    this.#boards = boards
  }
  list(actor: Actor) {
    return this.#store
      .all('SELECT id, title, created FROM templates WHERE person = ? ORDER BY created DESC, id', actor.person.id)
      .map((row) => ({ id: String(row['id']), title: String(row['title']), created: String(row['created']) }))
  }
  content(actor: Actor, id: string): FrameGroup | Refusal {
    const row = this.#store.one('SELECT content FROM templates WHERE id = ? AND person = ?', id, actor.person.id)
    return row === undefined ? notThere() : frameGroup.parse(JSON.parse(String(row['content'])))
  }
  /** Keeps frames of a board with all that is in them and the connectors between them. */
  save(actor: Actor, board: string, frames: readonly string[], title: string): string | Refusal {
    const may = this.#boards.access(actor, board)
    if (isRefusal(may)) return may
    if (!actor.mayEdit) return refuse('not_allowed', 'This key is for reading only')
    const group = groupOf(this.#boards.read(board).reader, frames)
    if (group === undefined) return refuse('deleted', 'Choose frames that are on the board')
    if (group.frames.length + group.connectors.length === 0)
      return refuse('invalid', 'Choose the frame that the line is attached to as well')
    const kept = freshIds(group, () => newId(''))
    if (isRefusal(kept)) return kept
    const content = JSON.stringify(kept)
    if (kept.frames.length > 1_000 || kept.connectors.length > 2_000 || content.length > mostLetters)
      return refuse('too_large', 'Keep less in one template: at most 1000 frames and 4 MB')
    return this.#store.together(() => {
      if (this.list(actor).length >= mostTemplates)
        return refuse('invalid', `You can keep ${mostTemplates} templates. Delete one first`)
      const id = newId('t_')
      this.#store.run(
        'INSERT INTO templates (id, person, title, content, created) VALUES (?, ?, ?, ?, ?)',
        id,
        actor.person.id,
        title,
        content,
        new Date().toISOString(),
      )
      return id
    })
  }
  delete(actor: Actor, id: string): Refusal | undefined {
    if (!actor.mayEdit) return refuse('not_allowed', 'This key is for reading only')
    const gone = this.#store.run('DELETE FROM templates WHERE id = ? AND person = ?', id, actor.person.id)
    return gone === 0 ? notThere() : undefined
  }
}
