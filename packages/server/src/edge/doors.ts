/**
 * Who comes in. A door asks who it is first, then how much they send, and only then whom a board can name. What is
 * behind one can be reached in no other way: it needs a `Person` or an `Entrance`, and only a door gives them.
 */
import { People, Respond, traceOf } from '@agent-access/client/effect'
import type { Entered } from '@agent-kit/product/effect'
import { refusal } from '@agent-kit/product/effect'
import { Context, Effect } from 'effect'
import { Agent } from '../actions/action.ts'
import { loadCrowd } from '../actions/page/board.ts'
import { mostInFile } from '../actions/page/files.ts'
import { type Fails, refused } from '../data/refusals.ts'
import { type Actor, agentOf, personOf } from '../rules/people.ts'
import { held, no, nothingSent, part, type Question, Sent } from './answers.ts'

/** Somebody who is signed in, at a page. */
export class Person extends Context.Service<Person, Actor>()('whiteboard/Person') {}
/** An agent, with what its calls work with and who hears of them. */
export class Entrance extends Context.Service<Entrance, Entered<Agent>>()('whiteboard/Entrance') {}
export class SignedOut extends refusal<SignedOut>()('SignedOut', { status: 401, code: 'signed_out' }) {}

const megabyte = 1024 * 1024
/** Nothing is read of what comes with these. */
const isLook = ({ request: { method } }: Question) => method === 'GET' || method === 'HEAD'
const sent = (ask: Question) =>
  isLook(ask)
    ? Effect.succeed(nothingSent)
    : held(ask, ask.url.pathname === '/api/board-files' ? mostInFile : 12 * megabyte)

const whoIsIt = Effect.fnUntraced(function* ({ request, query }: Question) {
  const identity = yield* (yield* People).who(request)
  // A page that is still open for one person does not act for the next one who signs in to the same browser.
  if (identity === null || (query['as'] ?? identity.person.id) !== identity.person.id)
    return yield* new SignedOut({ message: 'Sign in first' })
  return personOf(identity)
})
/** For pages. */
export const signedIn = Effect.fnUntraced(function* (ask: Question) {
  const actor = yield* whoIsIt(ask),
    body = yield* sent(ask)
  // It may have taken a while to arrive, and its person may have signed out since.
  const still = isLook(ask) ? actor : yield* whoIsIt(ask)
  return Context.make(Person, still).pipe(Context.add(Sent, body))
})
/** The same, for what is about one board. Whom one can mention is known elsewhere, and what follows cannot wait for it. */
export const atBoard = Effect.fnUntraced(function* (ask: Question) {
  const services = yield* signedIn(ask)
  yield* loadCrowd(part(ask, 'id'))
  return services
})

const signIn = new SignedOut({ message: 'Say which agent this is: Authorization: Bearer ...' })
/** For agents and programs. */
export const agent = Effect.fnUntraced(function* (ask: Question) {
  const people = yield* People,
    isMcp = ask.url.pathname === '/mcp'
  const identity = yield* people.agent(ask.request).pipe(
    Effect.catchTag('Respond', (answer) => {
      // Who speaks MCP knows what to do with this answer.
      if (isMcp) return Effect.fail(answer)
      const challenge = answer.response.headers.get('WWW-Authenticate') ?? 'Bearer'
      return Effect.fail(new Respond({ response: no(signIn, { 'WWW-Authenticate': challenge }) }))
    }),
  )
  if (!identity.scopes.includes('read'))
    return yield* refused('not_allowed', 'This agent may not read boards. Connect it again and let it')
  const body = yield* sent(ask)
  return Context.make(Entrance, {
    scopes: identity.scopes,
    services: Context.make(Agent, agentOf(identity, traceOf(ask.request))),
    record: (done) => people.record(identity, { ...done, item: done.item ?? null }),
  }).pipe(Context.add(Sent, body))
})
/** The door that an address is behind, also where there is nothing: who is not let in does not hear that. */
export const doorOf = (ask: Question): Effect.Effect<unknown, Fails | SignedOut | Respond, People> => {
  const { pathname } = ask.url
  if (pathname === '/mcp' || pathname.startsWith('/v1/')) return agent(ask)
  return pathname.startsWith('/api/') && pathname !== '/api/me' ? signedIn(ask) : Effect.void
}
