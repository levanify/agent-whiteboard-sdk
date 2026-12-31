import { bridge, webHandler } from '@agent-kit/product/effect'
import { Effect, Layer } from 'effect'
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

/** One process at a time has to do all the work on a database: open boards are held in its memory. */
export function createWhiteboard(
  settings: Settings,
): Promise<{ readonly app: WhiteboardApp; readonly close: () => Promise<void> }> {
  const { run, close } = bridge(
    Layer.provideMerge(
      Layer.suspend(() => whiteboardLayer(settings)),
      toErrors,
    ),
  )
  return run(
    Effect.gen(function* () {
      const answer = yield* webHandler(whiteboardApp(new URL(settings.origin).origin)),
        fetch = (request: Request) => answer(request)
      const app: WhiteboardApp = {
        fetch,
        // Put together as text, because a path such as "//api" would be the name of a server otherwise.
        request: (path, init) =>
          fetch(
            path instanceof Request
              ? path
              : new Request(/^\w+:\/\//.test(path) ? path : `http://localhost${path}`, init),
          ),
      }
      /** Resolves when what has begun is saved and answered, and Agent Access knows what agents did until now. */
      return { app, close }
    }),
  )
}
