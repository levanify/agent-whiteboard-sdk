import { Stopping, webHandler } from '@agent-kit/product/effect'
import { Context, Deferred, Effect, FiberSet, Layer, ManagedRuntime, Scope } from 'effect'
import { type Settings, whiteboardApp, whiteboardLayer } from './effect.ts'
import { toErrors } from './logs.ts'

export type { Settings } from './effect.ts'

/** What `@agent-access/client` has to know about a whiteboard. */
export const peopleOf = (origin: string) =>
  ({
    ...{ project: 'whiteboard', origin: new URL(origin).origin, resource: new URL('/mcp', origin).href },
    scopes: ['read', 'write'],
  }) as const
/** What can be put behind any server that gives a `Request` and takes a `Response`. */
export interface WhiteboardApp {
  readonly fetch: (request: Request) => Promise<Response>
  /** The same with a path, for tests. */
  readonly request: (path: string | Request, init?: RequestInit) => Promise<Response>
}

/** Answers requests, and at the end those that came before it. */
class Answers extends Context.Service<Answers, WhiteboardApp['fetch']>()('whiteboard/Answers') {
  static readonly layerFor = (origin: string) =>
    Layer.effect(
      Answers,
      Effect.gen(function* () {
        const handle = yield* webHandler(whiteboardApp(origin)),
          // What takes too long hears from what is closed, and is not cut off, so its scope has no end.
          going = yield* Scope.provide(FiberSet.make<Response>(), yield* Scope.make()),
          run = yield* FiberSet.runtimePromise(going)<never>()
        // Whoever sent half a request, and nothing more, does not hold up the end.
        yield* Effect.addFinalizer(() => Effect.timeoutOption(FiberSet.awaitEmpty(going), '15 seconds'))
        return (request) => run(Effect.promise(() => handle(request)))
      }),
    )
}
/** One process at a time has to do all the work on a database: open boards are held in its memory. */
export async function createWhiteboard(
  settings: Settings,
): Promise<{ readonly app: WhiteboardApp; readonly close: () => Promise<void> }> {
  const stopping = Deferred.makeUnsafe<void>(),
    runtime = ManagedRuntime.make(
      Answers.layerFor(new URL(settings.origin).origin).pipe(
        Layer.provide(Layer.merge(whiteboardLayer(settings), Layer.succeed(Stopping, stopping))),
        Layer.provideMerge(toErrors),
      ),
    ),
    answer = await runtime.runPromise(Answers)
  const closed = () => Response.json({ refused: 'unavailable', message: 'The whiteboard is closed' }, { status: 503 }),
    /** What comes after the end began is not begun, or the end would wait for it too. */
    fetch = (request: Request) => (Deferred.isDoneUnsafe(stopping) ? Promise.resolve(closed()) : answer(request))
  return {
    app: {
      fetch,
      // Put together as text, because a path such as "//api" would be the name of a server otherwise.
      request: (path, init) =>
        fetch(
          path instanceof Request ? path : new Request(/^\w+:\/\//.test(path) ? path : `http://localhost${path}`, init),
        ),
    },
    /** Resolves when all is saved, and Agent Access knows what agents did until now. */
    close: async () => {
      Deferred.doneUnsafe(stopping, Effect.void)
      await runtime.dispose()
    },
  }
}
