/** What a page asks that is not about one board: lists, templates and folders. */
import { People } from '@agent-access/client/effect'
import { isUpTo, trimmed } from '@agent-whiteboard/engine'
import { Effect, Schema } from 'effect'
import { Boards } from '../../services/boards.ts'
import { Previews } from '../../services/previews.ts'
import { Shelf } from '../../services/shelf.ts'
import { SavedTemplates } from '../../services/templates.ts'
import { type From, sending } from './ask.ts'

const title = trimmed.check(Schema.isMinCodePoints(1), isUpTo(200)),
  nameOfFolder = Schema.Struct({ name: trimmed.check(Schema.isMinCodePoints(1), isUpTo(120)) }),
  newBoard = Schema.Struct({ title, organization: Schema.optional(Schema.String.check(isUpTo(100))) }),
  fromFrames = Schema.Struct({
    board: Schema.String,
    frames: Schema.Array(Schema.String).check(Schema.isMinLength(1), Schema.isMaxLength(1_000)),
    title,
  })

/** How to connect an agent. */
export const connecting = ({ actor }: From) => Effect.flatMap(People, (people) => people.connecting(actor.identity))

export const templates = Effect.fnUntraced(function* ({ actor }: From) {
  return { templates: yield* (yield* SavedTemplates).list(actor) }
})
export const template = ({ actor, id }: From) => Effect.flatMap(SavedTemplates, (saved) => saved.content(actor, id))
export const saveTemplate = sending(
  fromFrames,
  Effect.fnUntraced(function* ({ actor }, { board, frames, title }) {
    return { id: yield* (yield* SavedTemplates).save(actor, board, frames, title) }
  }),
)
export const deleteTemplate = ({ actor, id }: From) =>
  Effect.flatMap(SavedTemplates, (saved) => saved.delete(actor, id))

export const boards = Effect.fnUntraced(function* ({ actor }: From) {
  const all = yield* Boards
  return {
    boards: yield* all.list(actor),
    deleted: yield* all.deleted(actor),
    folders: yield* (yield* Shelf).folders(actor),
  }
})
export const createBoard = sending(
  newBoard,
  Effect.fnUntraced(function* ({ actor }, { title, organization }) {
    return { id: yield* (yield* Boards).create(actor, title, { organization }) }
  }),
)
export const deleteForever = ({ actor, id }: From) => Effect.flatMap(Boards, (all) => all.deleteForever(actor, id))
export const search = Effect.fnUntraced(function* ({ actor, query }: From) {
  return { found: yield* (yield* Previews).search(actor, query['text'] ?? '') }
})

export const addFolder = sending(nameOfFolder, ({ actor }, { name }) =>
  Effect.flatMap(Shelf, (shelf) => shelf.addFolder(actor, name)),
)
export const renameFolder = sending(nameOfFolder, ({ actor, id }, { name }) =>
  Effect.flatMap(Shelf, (shelf) => shelf.renameFolder(actor, id, name)),
)
export const removeFolder = ({ actor, id }: From) => Effect.flatMap(Shelf, (shelf) => shelf.removeFolder(actor, id))
