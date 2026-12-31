/** The addresses that the pages ask, for people who are signed in. */
import { answerSharing, People } from '@agent-access/client/effect'
import type { Refusal, Route } from '@agent-kit/product/effect'
import { Effect, type Schema } from 'effect'
import { outward } from '../actions/action.ts'
import type { From, PageAct } from '../actions/page/ask.ts'
import * as board from '../actions/page/board.ts'
import * as changes from '../actions/page/changes.ts'
import * as person from '../actions/page/person.ts'
import * as together from '../actions/page/together.ts'
import type { Fails } from '../data/refusals.ts'
import { personOf } from '../rules/people.ts'
import { again, body, json, on, part, type Question, Sent, tooLarge } from './answers.ts'
import { Person } from './doors.ts'

const from = (ask: Question) =>
  Effect.map(
    Person,
    (actor): From => ({ actor, id: part(ask, 'id'), part: (name) => part(ask, name), query: ask.query }),
  )
const told = (given: unknown) => json(typeof given === 'object' && given !== null ? given : {})
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
/** Without a body, or with one that is not looked at. */
const asks = <R>(
  method: Method,
  path: `/api/${string}`,
  run: (from: From) => Effect.Effect<unknown, Fails, R>,
): Route<R | Person> =>
  on(
    method,
    path,
    Effect.fnUntraced(function* (ask) {
      return told(yield* run(yield* from(ask)))
    }),
  )
const sends = <S extends Schema.ConstraintDecoder<unknown>, R>(
  method: Method,
  path: `/api/${string}`,
  { sends, most = Number.POSITIVE_INFINITY, run }: PageAct<S, R>,
): Route<R | Person | Sent> =>
  on(
    method,
    path,
    Effect.fnUntraced(function* (ask) {
      if ((yield* Sent).text.length > most) return yield* tooLarge
      const sent = yield* body(sends)
      return told(yield* run(yield* from(ask), sent))
    }),
  )

/** What a page hears before anybody is signed in. */
export const meRoute = on(
  'GET',
  '/api/me',
  Effect.fnUntraced(function* ({ request }) {
    const people = yield* People,
      identity = yield* people.who(request)
    if (identity === null) return json({ person: null })
    const { person } = personOf(identity),
      organizations = identity.organizations.map(({ id, name }) => ({ id, name }))
    return json({ person, organizations, isAlone: people.kind === 'me' })
  }),
)
/** What is not about one board, and what comes many times a second. */
export const personRoutes = [
  asks('GET', '/api/connecting', person.connecting),
  asks('GET', '/api/templates', person.templates),
  asks('GET', '/api/templates/:id', person.template),
  sends('POST', '/api/templates', person.saveTemplate),
  asks('DELETE', '/api/templates/:id', person.deleteTemplate),
  asks('GET', '/api/boards', person.boards),
  sends('POST', '/api/boards', person.createBoard),
  asks('DELETE', '/api/trash/:id', person.deleteForever),
  asks('GET', '/api/search', person.search),
  sends('POST', '/api/folders', person.addFolder),
  sends('PATCH', '/api/folders/:id', person.renameFolder),
  asks('DELETE', '/api/folders/:id', person.removeFolder),
  sends('POST', '/api/boards/:id/here', together.here),
  sends('POST', '/api/boards/:id/react', together.react),
]

/** What a browser may do with a drawing that somebody made: nothing but show it. */
export const drawn = (type: string) => ({
  'Content-Type': type,
  'Content-Security-Policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'",
})
const previewRoute = on(
  'GET',
  '/api/boards/:id/preview.svg',
  Effect.fnUntraced(function* (ask) {
    return new Response(yield* board.preview(yield* from(ask)), { headers: drawn('image/svg+xml') })
  }),
)
const sorry = ({ code, message, status }: Refusal) => json({ error: { code, message } }, status)
/** For `<agent-share>`. */
const sharingRoute = on(
  ['GET', 'POST', 'DELETE'],
  '/api/boards/:id/sharing',
  Effect.fnUntraced(function* (ask) {
    const asked = yield* from(ask),
      item = yield* outward(board.shared(asked)).pipe(Effect.catch((error) => Effect.succeed(sorry(error))))
    if (item instanceof Response) return item
    return yield* answerSharing(yield* People, again(ask, yield* Sent), asked.actor.identity, item)
  }),
)
export const boardRoutes = [
  asks('GET', '/api/boards/:id', board.board),
  sends('PATCH', '/api/boards/:id', board.rename),
  asks('DELETE', '/api/boards/:id', board.remove),
  asks('POST', '/api/boards/:id/bring-back', board.bringBack),
  sends('POST', '/api/boards/:id/duplicate', board.duplicate),
  previewRoute,
  sends('PUT', '/api/boards/:id/filed', board.file),
  asks('GET', '/api/boards/:id/seen-comments', board.seenComments),
  sends('PUT', '/api/boards/:id/seen-comments', board.markComments),
  sharingRoute,
  sends('POST', '/api/boards/:id/changes', changes.change),
  sends('POST', '/api/boards/:id/undo', changes.undo),
  asks('GET', '/api/boards/:id/history', changes.history),
  asks('GET', '/api/boards/:id/versions', changes.versions),
  asks('GET', '/api/boards/:id/versions/:revision', changes.version),
  sends('PUT', '/api/boards/:id/versions/:revision', changes.nameVersion),
  sends('POST', '/api/boards/:id/restore', changes.restore),
  sends('POST', '/api/boards/:id/gather', together.gather),
  sends('POST', '/api/boards/:id/timer', together.timer),
  sends('POST', '/api/boards/:id/vote', together.startVote),
  sends('POST', '/api/boards/:id/ballot', together.cast),
  asks('POST', '/api/boards/:id/vote/:vote/close', together.closeVote),
  asks('DELETE', '/api/boards/:id/vote/:vote', together.clearVote),
  asks('POST', '/api/boards/:id/round', together.startNotes),
  asks('POST', '/api/boards/:id/round/:round/reveal', together.revealNotes),
  sends('POST', '/api/boards/:id/private-note', together.writeNote),
  asks('DELETE', '/api/boards/:id/private-note/:note', together.removeNote),
]
