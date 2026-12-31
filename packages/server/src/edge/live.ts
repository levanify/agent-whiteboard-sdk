/** The line on which a page hears what others do. */
import { People } from '@agent-access/client/effect'
import { Stopping, streamed } from '@agent-kit/product/effect'
import { Array as Arr, Cause, Deferred, Effect, Option, Queue, type Scope, Stream } from 'effect'
import { revisionIn } from '../actions/page/ask.ts'
import { line } from '../actions/page/together.ts'
import { personOf } from '../rules/people.ts'
import { on, part } from './answers.ts'
import { Person } from './doors.ts'

/** A browser that connects again says which revision it had last, and only a change is one. */
const written = ({ said, revision }: { readonly said: object; readonly revision: number | undefined }) =>
  `data: ${JSON.stringify(said)}\n${revision === undefined ? '' : `id: ${revision}\n`}\n`
/** Proxies close a connection that says nothing for long, so it says that it is there when nothing else was said. */
const withBeats = <E, R>(texts: Stream.Stream<string, E, R>): Stream.Stream<string, E, Exclude<R, Scope.Scope>> =>
  // The scope is that of the line: whoever leaves it leaves the board.
  Stream.unwrap(
    Effect.map(Stream.toQueue(texts, { capacity: 1 }), (queue) =>
      Stream.fromPull(
        Effect.succeed(
          // It looks first and then takes, so that no time that runs out can lose what has just come.
          Queue.peek(queue).pipe(
            Effect.timeoutOption('20 seconds'),
            Effect.flatMap(
              Option.match({ onNone: () => Effect.succeed(': still here\n\n'), onSome: () => Queue.take(queue) }),
            ),
            Effect.map(Arr.of),
          ),
        ),
      ),
    ),
  )

export const liveRoute = on(
  'GET',
  '/api/boards/:id/live',
  Effect.fnUntraced(function* (ask) {
    const { request, header, query } = ask,
      people = yield* People,
      stopping = yield* Stopping
    const who = {
      session: header('Cookie') ?? '',
      now: Effect.map(people.who(request), (identity) => (identity === null ? undefined : personOf(identity))),
    }
    const after = yield* revisionIn(header('Last-Event-ID') ?? query['after'] ?? 0),
      heard = line(who, yield* Person, part(ask, 'id'), after)
    const encoder = new TextEncoder()
    const said = heard.pipe(
      Stream.map(written),
      withBeats,
      Stream.map((text) => encoder.encode(text)),
      Stream.interruptWhen(Deferred.await(stopping)),
      // The answer has begun, so there is nobody to tell but the log.
      Stream.catchCause((cause) =>
        Stream.fromEffectDrain(
          Cause.hasInterruptsOnly(cause)
            ? Effect.void
            : Effect.logError(`GET ${ask.url.pathname} failed:`, Cause.squash(cause)),
        ),
      ),
    )
    return yield* streamed(said, {
      headers: {
        ...{ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' },
        ...{ Connection: 'keep-alive', 'Transfer-Encoding': 'chunked' },
      },
    })
  }),
)
