/** What a page asks about one board, and who may open it. */
import type { Check, Share } from '@agent-access/client/effect'
import { among, isUpTo, roles, trimmed } from '@agent-whiteboard/engine'
import { Effect, Schema } from 'effect'
import { orRefuse, refused } from '../../data/refusals.ts'
import { Boards } from '../../services/boards.ts'
import { Crowd } from '../../services/crowd.ts'
import { Previews } from '../../services/previews.ts'
import { SeenComments } from '../../services/seen-comments.ts'
import { Shelf } from '../../services/shelf.ts'
import { Site } from '../site.ts'
import { type From, revision, sending } from './ask.ts'

const title = trimmed.check(Schema.isMinCodePoints(1), isUpTo(200)),
  filed = among({ starred: Schema.optional(Schema.Boolean), folder: Schema.optional(Schema.NullOr(Schema.String)) }),
  seen = Schema.Struct({ ids: Schema.Array(Schema.String.check(isUpTo(200))).check(Schema.isMaxLength(20_000)) })
const letters = new TextDecoder()

/** Whom a board can name is known elsewhere, and what a page asks about one cannot wait for it. */
export const loadCrowd = (board: string) => Effect.flatMap(Crowd, (crowd) => crowd.load(board))

/** What is known about the board, for somebody who may see it. */
const found = Effect.fnUntraced(function* ({ actor, id }: From) {
  const boards = yield* Boards,
    about = yield* boards.about(id),
    role = yield* orRefuse(boards.roleIn(about, actor, id))
  return about === undefined
    ? yield* refused('not_there', 'There is no such board, or you have no access to it')
    : { about, role }
})
export const board = Effect.fnUntraced(function* (from: From) {
  const { about, role } = yield* found(from),
    { revision, snapshot } = yield* (yield* Boards).read(from.id)
  return { title: about.title, role, revision, snapshot: letters.decode(snapshot()) }
})
export const rename = sending(Schema.Struct({ title }), ({ actor, id }, { title }) =>
  Effect.flatMap(Boards, (boards) => boards.rename(actor, id, title)),
)
export const remove = ({ actor, id }: From) => Effect.flatMap(Boards, (boards) => boards.delete(actor, id))
export const bringBack = ({ actor, id }: From) => Effect.flatMap(Boards, (boards) => boards.bringBack(actor, id))
export const duplicate = sending(
  Schema.Struct({ title, revision: Schema.optional(revision) }),
  Effect.fnUntraced(function* ({ actor, id }, { title, revision }) {
    return { id: yield* (yield* Boards).duplicate(actor, id, title, revision) }
  }),
)
/** A small picture of it, as SVG. */
export const preview = Effect.fnUntraced(function* (from: From) {
  const { about } = yield* found(from)
  return yield* (yield* Previews).preview(from.id, about.revision)
})
export const file = sending(filed, ({ actor, id }, where) =>
  Effect.flatMap(Shelf, (shelf) => shelf.file(actor, id, where)),
)
export const seenComments = ({ actor, id }: From) => Effect.flatMap(SeenComments, (seen) => seen.mark(actor, id))
export const markComments = sending(seen, ({ actor, id }, { ids }) =>
  Effect.flatMap(SeenComments, (seen) => seen.mark(actor, id, ids)),
)

/** Looked at again in the transaction that changes who may open the board. */
const again = (check: Check) => (shares: readonly Share[]) => Effect.fromResult(check(shares))
/** The board as `<agent-share>` has to know it. */
export const shared = Effect.fnUntraced(function* (from: From) {
  const { about, role } = yield* found(from),
    { id } = from,
    { origin } = yield* Site,
    boards = yield* Boards,
    { title: name, organization } = about
  if (organization === null)
    return yield* refused('not_allowed', 'This board belongs to nobody but you. Copy it into an organization to share')
  return {
    ...{ name, url: `${origin}/#${id}`, organization, publicly: false },
    roles: role === 'owner' ? roles : [],
    list: (yield* Crowd).shares(id),
    put: (share: Share, check: Check) => boards.share(id, share, again(check)),
    remove: (principal: Share['principal'], check: Check) => boards.unshare(id, principal, again(check)),
  }
})
