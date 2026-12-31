import { Database, type DatabaseError } from '@agent-kit/database/effect'
import { type FrameGroup, frameGroup, freshIds, groupOf } from '@agent-whiteboard/engine'
import { Context, Effect, Layer } from 'effect'
import { type Fails, orRefuse, refused } from '../data/refusals.ts'
import { type Actor, mayOnlyRead } from '../rules/people.ts'
import { saved } from '../rules/saved.ts'
import { Boards } from './boards.ts'
import { NewId } from './ids.ts'
import { now } from './time.ts'

const mostTemplates = 200
const mostLetters = 4_000_000
const notThere = refused('not_there', 'You have no such template')

export interface Kept {
  readonly id: string
  readonly title: string
  readonly created: string
}
/** The frames that people keep to use again. Only the person who kept them sees them. */
export class SavedTemplates extends Context.Service<
  SavedTemplates,
  {
    readonly list: (actor: Actor) => Effect.Effect<readonly Kept[], DatabaseError>
    readonly content: (actor: Actor, id: string) => Effect.Effect<FrameGroup, Fails>
    /** Keeps frames of a board with all that is in them and the connectors between them. */
    readonly save: (
      actor: Actor,
      board: string,
      frames: readonly string[],
      title: string,
    ) => Effect.Effect<string, Fails>
    readonly delete: (actor: Actor, id: string) => Effect.Effect<void, Fails>
  }
>()('whiteboard/SavedTemplates') {
  static readonly layer = Layer.effect(
    SavedTemplates,
    Effect.gen(function* () {
      const db = yield* Database,
        boards = yield* Boards,
        newId = yield* NewId
      return SavedTemplates.of({
        list: ({ person }) =>
          db.all<Kept>('SELECT id, title, created FROM templates WHERE person = $1 ORDER BY created DESC, id', [
            person.id,
          ]),
        content: Effect.fn('SavedTemplates.content')(function* ({ person }, id) {
          const row = yield* db.one<{ content: string }>(
            'SELECT content FROM templates WHERE id = $1 AND person = $2',
            [id, person.id],
          )
          return row === undefined ? yield* notThere : saved(frameGroup, row.content)
        }),
        save: Effect.fn('SavedTemplates.save')(function* (actor, board, frames, title) {
          yield* boards.access(actor, board)
          if (!actor.mayEdit) return yield* refused('not_allowed', mayOnlyRead)
          const group = groupOf((yield* boards.read(board)).reader, frames)
          if (group === undefined) return yield* refused('deleted', 'Choose frames that are on the board')
          if (group.frames.length + group.connectors.length === 0)
            return yield* refused('invalid', 'Choose the frame that the line is attached to as well')
          const kept = yield* orRefuse(freshIds(group, () => newId(''))),
            content = JSON.stringify(kept)
          if (kept.frames.length > 1_000 || kept.connectors.length > 2_000 || content.length > mostLetters)
            return yield* refused('too_large', 'Keep less in one template: at most 1000 frames and 4 MB')
          const { id: person } = actor.person,
            id = newId('t_'),
            add = Effect.gen(function* () {
              const has = yield* db.one<{ count: number }>('SELECT count(*) FROM templates WHERE person = $1', [person])
              if ((has?.count ?? 0) >= mostTemplates)
                return yield* refused('invalid', `You can keep ${mostTemplates} templates. Delete one first`)
              yield* db.run('INSERT INTO templates (id, person, title, content, created) VALUES ($1, $2, $3, $4, $5)', [
                id,
                person,
                title,
                content,
                yield* now,
              ])
            })
          yield* db.transaction(add, { lock: `templates:${person}` })
          return id
        }),
        delete: Effect.fn('SavedTemplates.delete')(function* (actor, id) {
          if (!actor.mayEdit) return yield* refused('not_allowed', mayOnlyRead)
          const gone = yield* db.run('DELETE FROM templates WHERE id = $1 AND person = $2', [id, actor.person.id])
          if (gone === 0) return yield* notThere
        }),
      })
    }),
  )
}
