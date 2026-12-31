/**
 * Every address of the server, and what each request passes before it gets to one: the headers, /access, where a page is,
 * who asks, how much they send, and then the route. No other spelling of an address is one.
 */
import { STATUS_CODES } from 'node:http'
import { People } from '@agent-access/client/effect'
import { httpApp, type Route, respond, route, within } from '@agent-kit/product/effect'
import { Effect, Option, Schema } from 'effect'
import { Asked, outward } from '../actions/action.ts'
import { signedOut } from '../actions/page/together.ts'
import { refused } from '../data/refusals.ts'
import { again, answered, bodyOf, held, type Question } from './answers.ts'
import * as doors from './doors.ts'
import { fontRoute, nothingHere, openRoute, takeRoute } from './file-routes.ts'
import { liveRoute } from './live.ts'
import { mcp } from './mcp.ts'
import { boardRoutes, meRoute, personRoutes } from './page-routes.ts'
import { openApi, programRoutes, whiteboard } from './programs.ts'

const securityHeaders = (origin: string) => ({
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Origin-Agent-Cluster': '?1',
  'Referrer-Policy': 'same-origin',
  ...(origin.startsWith('https:') ? { 'Strict-Transport-Security': 'max-age=15552000; includeSubDomains' } : {}),
  'X-Content-Type-Options': 'nosniff',
  'X-DNS-Prefetch-Control': 'off',
  'X-Download-Options': 'noopen',
  'X-Frame-Options': 'DENY',
  'X-Permitted-Cross-Domain-Policies': 'none',
  'X-XSS-Protection': '0',
})
/** Goes on every answer, also on those of Agent Access, whose headers cannot be changed. */
function secured(response: Response, all: Readonly<Record<string, string>>): Response {
  const { status, body } = response,
    // Node would send the status without its words.
    statusText = response.statusText || (STATUS_CODES[status] ?? ''),
    headers = new Headers(response.headers)
  for (const [name, value] of Object.entries(all)) headers.set(name, value)
  headers.delete('X-Powered-By')
  return new Response(body, { status, statusText, headers })
}

const isBelow = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`)
/** Pages for signing in and out, and what tells agents how to. */
const signingIn = Effect.fnUntraced(function* (ask: Question) {
  const { request, url } = ask,
    people = yield* People
  // From somebody whom we do not know, only a form for signing in is read at all.
  const mine = isBelow(url.pathname, '/access') ? yield* held(ask, 64 * 1024) : undefined
  const reply = yield* people.handle(mine === undefined ? request : again(ask, mine))
  if (reply?.status === 303 && url.pathname === '/access/signout') yield* signedOut(ask.header('Cookie') ?? '')
  return reply
})
const notOurs = () =>
  Response.json({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Origin not allowed' } }, { status: 403 })
/** A page on another site can make a browser send the cookie. It cannot make it send our Origin. */
function fromElsewhere({ request, url, header }: Question, origin: string): Response | null {
  const from = header('Origin')
  if (url.pathname === '/mcp') return from === undefined || from === origin ? null : notOurs()
  if (!isBelow(url.pathname, '/api') || request.method === 'GET' || from === origin) return null
  return Response.json({ refused: 'not_allowed', message: `Open the whiteboard at ${origin}` }, { status: 403 })
}

/** Bytes that are no text, such as "%E0%A4%A", are the name of no board. */
const textIn = Schema.decodeUnknownOption(Schema.StringFromUriComponent)
const namesNoBoard = (path: string) => /^\/(api|v1)\/boards\/./.test(path) && Option.isNone(textIn(path))
/** Nothing here. Whoever is not let in hears only that. */
const missing = (ask: Question) => {
  const { pathname } = ask.url
  const said = namesNoBoard(pathname)
    ? refused('not_there', 'There is no such board, or you have no access to it')
    : isBelow(pathname, '/v1')
      ? refused('not_there', 'There is nothing here. See /v1/openapi.json')
      : isBelow(pathname, '/api')
        ? refused('not_there', 'There is nothing at this address')
        : Effect.succeed(nothingHere())
  return answered(ask, Effect.andThen(doors.doorOf(ask), said))
}
type Handler<R> = Route<R>['handler']
/** Nobody keeps what programs and pages are told, unless the answer says so itself. */
const unkept =
  <R>(handler: Handler<R>): Handler<R> =>
  (ask) =>
    Effect.map(answered(ask, handler(ask)), (response) => {
      if (!response.headers.has('Cache-Control')) response.headers.set('Cache-Control', 'no-store')
      return response
    })
const kept = <R>(one: Route<R>): Route<R> => ({ ...one, handler: unkept(one.handler) })
/** Whoever hangs up leaves behind what they began: a change is made, and Agent Access hears of every call. */
const finished = <R>(one: Route<R>): Route<R> => ({
  ...one,
  handler: (ask) => Effect.uninterruptible(one.handler(ask)),
})
/** Who speaks MCP hears of a mistake without a word on how long an answer may be kept. */
const mcpDoor = (ask: Question) =>
  outward(doors.agent(ask)).pipe(
    Effect.provideService(Asked, `${ask.request.method} ${ask.url.pathname}`),
    Effect.catch((error) =>
      error._tag === 'Respond' ? Effect.fail(error) : respond(Response.json(bodyOf(error), { status: error.status })),
    ),
  )

/** `origin` is the address people open, such as https://whiteboard.example.com. `pages` are files that everybody may load. */
export function whiteboardApp<R = never>(origin: string, pages: readonly Route<R>[] = []) {
  const headers = securityHeaders(origin)
  const onBoards = [...boardRoutes, takeRoute, liveRoute],
    ofPerson = [...personRoutes, openRoute]
  const routes = [
    ...within('', mcpDoor, [finished(mcp)]),
    ...within('', doors.agent, programRoutes.map(finished)).map(kept),
    kept(meRoute),
    ...within('', doors.signedIn, ofPerson).map(kept),
    ...within('', doors.atBoard, onBoards).map(kept),
    fontRoute,
    ...pages,
  ]
  return httpApp({
    open: [route('GET', '/healthz', () => Effect.succeed(new Response('ok'))), openApi(origin)],
    // Somebody who signs out and leaves at once is signed out.
    before: (ask) =>
      Effect.uninterruptible(
        answered(
          ask,
          Effect.map(signingIn(ask), (reply) => reply ?? fromElsewhere(ask, origin)),
        ),
      ),
    routes,
    missing: (ask) => (/^\/(api|v1)(\/|$)/.test(ask.url.pathname) ? unkept(missing)(ask) : missing(ask)),
    after: (response) => secured(response, headers),
    // Who asks comes before how much they send, so the doors hold a request to its limit.
    maxBytes: Number.POSITIVE_INFINITY,
    refusals: whiteboard.refusals,
  })
}
