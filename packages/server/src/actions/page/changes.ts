/** Changes of a board that a page makes, and the earlier versions that it shows. */
import { isUpTo, SentChange, SentUndo, trimmed } from '@agent-whiteboard/engine'
import { Effect, Schema } from 'effect'
import { Boards } from '../../services/boards.ts'
import { Changes } from '../../services/changes.ts'
import { Versions } from '../../services/versions.ts'
import { type From, revision, revisionIn, sending } from './ask.ts'

const restored = Schema.Struct({
  revision,
  changeId: Schema.String.check(Schema.isMinCodePoints(8), isUpTo(100)),
})
const letters = new TextDecoder()

export const change = sending(
  SentChange,
  Effect.fnUntraced(function* ({ actor, id }, sent) {
    return { change: yield* (yield* Changes).change(actor, id, sent) }
  }),
)
export const undo = sending(
  SentUndo,
  Effect.fnUntraced(function* ({ actor, id }, sent) {
    return { change: yield* (yield* Changes).undo(actor, id, sent) }
  }),
)
export const restore = sending(
  restored,
  Effect.fnUntraced(function* ({ actor, id }, asked) {
    return { change: yield* (yield* Changes).restore(actor, id, asked) }
  }),
)
export const history = Effect.fnUntraced(function* ({ actor, id, query }: From) {
  yield* (yield* Boards).access(actor, id)
  const { before, by, byName } = query,
    author = by === undefined || byName === undefined ? undefined : { by, byName },
    until = before === undefined ? undefined : yield* revisionIn(before)
  return { changes: yield* (yield* Changes).history(id, { before: until, author }) }
})

export const versions = Effect.fnUntraced(function* ({ actor, id }: From) {
  yield* (yield* Boards).access(actor, id)
  const named = yield* Versions
  return { versions: yield* named.list(id), authors: yield* named.authors(id) }
})
export const version = Effect.fnUntraced(function* ({ actor, id, part }: From) {
  const boards = yield* Boards
  yield* boards.access(actor, id)
  const old = yield* boards.at(id, yield* revisionIn(part('revision')))
  return { snapshot: letters.decode(old.save()) }
})
export const nameVersion = sending(
  Schema.Struct({ name: trimmed.check(isUpTo(120)) }),
  Effect.fnUntraced(function* ({ actor, id, part }, { name }) {
    const at = yield* revisionIn(part('revision'))
    yield* (yield* Versions).name(actor, id, at, name)
  }),
)
