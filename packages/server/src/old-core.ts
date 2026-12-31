/**
 * Only while the rest of the server moves, and for tests that speak with promises: the services with the methods that
 * such code knows. A refusal is a value there. Nothing new is written against this.
 */
import { AccessError, type Principal, type Share } from '@agent-access/client'
import { AccessRefused, AccessUnreachable, type People } from '@agent-access/client/effect'
import type { Database } from '@agent-kit/database/effect'
import { isRefusal, type Refusal, refuse } from '@agent-whiteboard/engine'
import { Cause, Context, Effect, Exit, type ManagedRuntime } from 'effect'
import { isRefused, type Refused } from './data/refusals.ts'
import type { Actor } from './rules/people.ts'
import { Boards } from './services/boards.ts'
import { Changes } from './services/changes.ts'
import { Crowd } from './services/crowd.ts'
import { MeetingNews } from './services/meeting-news.ts'
import { Meetings } from './services/meetings.ts'
import { Previews } from './services/previews.ts'
import { PrivateNotes } from './services/private-notes.ts'
import { SeenComments } from './services/seen-comments.ts'
import { Shelf } from './services/shelf.ts'
import { SavedTemplates } from './services/templates.ts'
import { UploadShelf } from './services/uploads.ts'
import { Versions } from './services/versions.ts'

export type Core =
  | (Boards | Changes | Crowd | Database | MeetingNews | Meetings | People | Previews | PrivateNotes)
  | (SeenComments | Shelf | SavedTemplates | UploadShelf | Versions)

/** The value of an effect. A refusal of ours comes back as a value, and all else is thrown as it was before. */
export function asPromised<A, E>(exit: Exit.Exit<A, E>): A | (Refused extends E ? Refusal : never) {
  if (Exit.isSuccess(exit)) return exit.value
  const error = Cause.squash(exit.cause)
  if (error instanceof AccessRefused || error instanceof AccessUnreachable)
    throw new AccessError(error.code, error.message)
  if (isRefused(error)) return refuse(error.code, error.message) as Refused extends E ? Refusal : never
  throw error
}
type Given<E> = Extract<E, Refused> extends never ? never : Refusal
type Nothing = ReturnType<() => void>
type Promised<S> = {
  readonly [Name in keyof S]: S[Name] extends (...given: infer Args) => Effect.Effect<infer A, infer E>
    ? (...given: Args) => Promise<([A] extends [Nothing] ? undefined : A) | Given<E>>
    : S[Name] extends Effect.Effect<infer A, infer _E>
      ? () => Promise<A>
      : S[Name]
}
type Run = <A, E>(work: Effect.Effect<A, E>) => Promise<A | Refusal>

/** Each method of a service, with promises. What does not wait for anything stays as it is. */
function promised<S extends object>(run: Run, service: S): Promised<S> {
  const methods = Object.entries(service).map(([name, method]: [string, unknown]) => {
    if (Effect.isEffect(method)) return [name, () => run(method as Effect.Effect<unknown>)]
    if (typeof method !== 'function') return [name, method]
    return [
      name,
      (...given: unknown[]) => {
        const gives: unknown = method(...given)
        return Effect.isEffect(gives) ? run(gives as Effect.Effect<unknown>) : gives
      },
    ]
  })
  return Object.fromEntries(methods) as Promised<S>
}
/** What promise code checks by throwing. */
const checked = (check: (shares: Share[]) => void) => (shares: Share[]) =>
  Effect.try({ try: () => check(shares), catch: (error) => error }).pipe(
    Effect.catch((error) =>
      error instanceof AccessError && error.code !== 'upstream'
        ? Effect.fail(new AccessRefused({ code: error.code, message: error.message }))
        : Effect.die(error),
    ),
  )

/** All services of a runtime that is built. */
export async function oldCore(runtime: ManagedRuntime.ManagedRuntime<Core, unknown>) {
  const services = await runtime.context(),
    running = new Set<Promise<unknown>>(),
    exitOf = <A, E>(work: Effect.Effect<A, E, Core>) => {
      const exit = runtime.runPromiseExit(work)
      running.add(exit)
      return exit.finally(() => running.delete(exit))
    },
    run: Run = async (work) => asPromised(await exitOf(work)),
    one = <I extends Core, S extends object>(key: Context.Key<I, S>) => promised(run, Context.get(services, key)),
    /** Where the caller has checked that it is there. */
    sure = async <A>(work: Effect.Effect<A, unknown>): Promise<A> => {
      const gives = await run(work)
      if (isRefusal(gives)) throw new Error(gives.message)
      return gives
    },
    core = Context.get(services, Boards),
    crowd = one(Crowd),
    boards = one(Boards),
    changes = one(Changes),
    meetings = one(Meetings),
    news = Context.get(services, MeetingNews)
  return {
    run,
    /** Ends when nothing runs any more, and whoever asked has had time to ask for the next thing or to answer. */
    over: async (): Promise<void> => {
      while (running.size > 0) {
        await Promise.all(running)
        await new Promise((resolve) => setImmediate(resolve))
      }
    },
    crowd,
    boards: {
      ...boards,
      ...changes,
      crowd,
      changeAfter: changes.after,
      read: (board: string) => sure(core.read(board)),
      turn: <T>(board: string, work: () => Promise<T>): Promise<T> =>
        exitOf(core.turn(board, Effect.promise(work))).then((exit) => {
          if (Exit.isSuccess(exit)) return exit.value
          throw Cause.squash(exit.cause)
        }),
      share: (board: string, share: Share, check: (shares: Share[]) => void) =>
        run(core.share(board, share, checked(check))).then(() => undefined),
      unshare: (board: string, principal: Principal, check: (shares: Share[]) => void) =>
        run(core.unshare(board, principal, checked(check))).then(() => undefined),
      /** The board for a job that waits for its turn. Until then nothing of it is kept, and access is asked for again. */
      atItsTurn: (actor: Actor, board: string, version?: number) => {
        const taken = {
          revision: 0,
          board: () =>
            run(
              Effect.gen(function* () {
                yield* core.access(actor, board)
                const seen = yield* core.version(board, version)
                taken.revision = seen.revision
                return seen.snapshot()
              }),
            ),
        }
        return taken
      },
    },
    meetings: {
      ...meetings,
      listen: news.listen,
      notes: one(PrivateNotes),
      read: async (board: string, person?: string) => (await meetings.readForAll(board))(person),
    },
    previews: {
      ...one(Previews),
      preview: (board: string, revision: number) => sure(Context.get(services, Previews).preview(board, revision)),
      search: (actor: Actor, text: string) => sure(Context.get(services, Previews).search(actor, text)),
    },
    seenComments: one(SeenComments),
    shelf: one(Shelf),
    templates: one(SavedTemplates),
    uploads: one(UploadShelf),
    versions: one(Versions),
  }
}
type Old = Awaited<ReturnType<typeof oldCore>>
export type OldBoards = Old['boards']
export type OldCrowd = Old['crowd']
export type OldMeetings = Old['meetings']
export type OldParts = Pick<
  Old,
  'boards' | 'crowd' | 'meetings' | 'previews' | 'seenComments' | 'shelf' | 'templates' | 'uploads' | 'versions'
>
