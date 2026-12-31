/** What the routes share: reading a request, and writing the answer to it. */
import type { Respond as OfAccess } from '@agent-access/client/effect'
import { type Ask, type Refusal, type Respond, type Route, route } from '@agent-kit/product/effect'
import { Context, Effect, Result, type Schema, Stream } from 'effect'
import { read } from '../actions/page/ask.ts'
import { type Fails, Invalid, TooLarge } from '../data/refusals.ts'
import { Asked, outward } from './outward.ts'

/** A request without its body. Nobody reads one that is not held to a limit, so it comes from `Sent`. */
export type Question = Omit<Ask, 'text' | 'bytes' | 'json' | 'form'>
/** The body of a request, once it is sure who sent it and that it is not too large. */
export class Sent extends Context.Service<Sent, { readonly bytes: Uint8Array<ArrayBuffer>; readonly text: string }>()(
  'whiteboard/Sent',
) {}
export const nothingSent: Sent['Service'] = { bytes: new Uint8Array(), text: '' }

export const json = (data: object = {}, status = 200, headers: Readonly<Record<string, string>> = {}) =>
  Response.json(data, { status, headers })
export const bodyOf = ({ code, message }: Pick<Refusal, 'code' | 'message'>) => ({ refused: code, message })
export const no = (refusal: Refusal, headers?: Readonly<Record<string, string>>) =>
  json(bodyOf(refusal), refusal.status, headers)

export const notJson = new Invalid({ message: 'Send JSON' })
export const tooLarge = new TooLarge({ message: 'Send less at a time' })

/** Reads the body, and stops where it is larger than `most` bytes. */
export const held = Effect.fnUntraced(function* (
  { request }: Question,
  most: number,
): Effect.fn.Return<Sent['Service'], TooLarge> {
  const { body, headers } = request
  if (body === null) return nothingSent
  if (!headers.has('Transfer-Encoding') && Number.parseInt(headers.get('Content-Length') ?? '0', 10) > most)
    return yield* tooLarge
  const parts: Uint8Array[] = []
  let size = 0
  yield* Stream.fromReadableStream({ evaluate: () => body, onError: (error) => error }).pipe(
    Stream.orDie,
    Stream.runForEach((part: Uint8Array) => {
      size += part.byteLength
      if (size > most) return Effect.fail(tooLarge)
      parts.push(part)
      return Effect.void
    }),
  )
  const bytes = new Uint8Array(Buffer.concat(parts))
  return { bytes, text: new TextDecoder().decode(bytes) }
})
/** The same request with the body that was read, for what works with a web `Request`. */
export const again = ({ request }: Question, { bytes }: Sent['Service']): Request =>
  request.body === null
    ? request
    : new Request(request.url, {
        method: request.method,
        headers: request.headers,
        signal: request.signal,
        body: bytes,
      })

export const parsed = (text: string): Effect.Effect<unknown, Invalid> =>
  Effect.fromResult(Result.try({ try: (): unknown => JSON.parse(text), catch: () => notJson }))
/** The body, with the fields that this knows. */
export const body = <S extends Schema.ConstraintDecoder<unknown>>(shape: S) =>
  Effect.flatMap(Sent, ({ text }) => Effect.flatMap(parsed(text), (given) => read(shape, given)))
/** A named part of the path. Its route is not found without it. */
export const part = ({ params }: Question, name: string) => params[name] ?? ''

type Ends = Refusal | Fails | Respond | OfAccess
const isAnswer = (error: Ends): error is Respond | OfAccess => error._tag === 'Respond'
/** Ends a request with an answer, whatever came of the work. What nobody expected is only in the log. */
export const answered = <A, E extends Ends, R>(
  { request, url }: Question,
  work: Effect.Effect<A, E, R>,
): Effect.Effect<A | Response, never, R> =>
  outward(work).pipe(
    Effect.catch((error: Ends) => Effect.succeed(isAnswer(error) ? error.response : no(error))),
    // Without what stands after the path: somebody may have written it.
    Effect.provideService(Asked, `${request.method} ${url.pathname}`),
  )
/** A route that says no in the words of this product. */
export const on = <E extends Ends, R>(
  method: Parameters<typeof route>[0],
  path: `/${string}`,
  run: (ask: Question) => Effect.Effect<Response, E, R>,
): Route<R> => route(method, path, (ask) => answered(ask, run(ask)))
