import { layerFrom } from '@agent-access/client/effect'
import { Database, Files } from '@agent-kit/database/effect'
import type { LiveEvent } from '@agent-whiteboard/engine'
import { Context, Effect, Fiber, Layer, ManagedRuntime, Stream } from 'effect'
import { expect } from 'vitest'
import { toErrors } from './logs.ts'
import type { openedBoards } from './opened.testing.ts'
import { withPromises } from './promised.testing.ts'
import type { Actor } from './rules/people.ts'
import { aroundLayer } from './services/around.ts'
import { Changes } from './services/changes.ts'
import { coreLayer } from './services/core.ts'
import { CheckEvery, Rooms } from './services/rooms.ts'
import { type Of, staff } from './windows.testing.ts'

type Boards = Pick<Awaited<ReturnType<typeof openedBoards>>, 'db' | 'id'>
/** For tests: a server on these boards with everything that people do together, and nothing of HTTP around it. */
export async function serverOn(
  { db, id }: Boards,
  { checkEvery = 20, database = (one: Database['Service']) => one, session = 's' } = {},
) {
  const given = Layer.effect(Database, Effect.map(Database, database)).pipe(
      Layer.provide(Database.layerFrom(db)),
      Layer.provideMerge(Layer.merge(layerFrom(staff.people), toErrors)),
    ),
    runtime = ManagedRuntime.make(
      Rooms.layer.pipe(
        Layer.provideMerge(aroundLayer),
        Layer.provideMerge(coreLayer(Files.layer())),
        Layer.provideMerge(given),
        Layer.provide(Layer.succeed(CheckEvery, checkEvery)),
      ),
    ),
    services = await runtime.context(),
    [rooms, changes] = [Context.get(services, Rooms), Context.get(services, Changes)],
    { boards, meetings } = await withPromises(runtime)
  /** One window that takes what it is told as fast as it comes, or waits for `slowly` after each. */
  const windowOf = (
    actor: Actor,
    {
      after = 0,
      now = Effect.succeed<Actor | undefined>(actor),
      slowly = (): Effect.Effect<void> => Effect.void,
      board = id,
    } = {},
  ) => {
    const heard: LiveEvent[] = [],
      reading = Effect.runFork(
        rooms.join({ session, now }, actor, board, after).pipe(
          Stream.runForEach((event) => {
            heard.push(event)
            return slowly()
          }),
        ),
      )
    const all = <Kind extends LiveEvent['kind']>(kind: Kind) =>
      heard.filter((event): event is Of<Kind> => event.kind === kind)
    return {
      heard,
      all,
      revisions: () => all('changed').map(({ change }) => change.revision),
      /** The window is closed in the middle of whatever it does. */
      stop: () => Effect.runPromise(Fiber.interrupt(reading)),
      /** How its line ended. */
      over: () => Effect.runPromise(Fiber.await(reading)),
      until: (look: () => unknown, timeout = 5_000) => expect.poll(look, { timeout, interval: 5 }).toBeTruthy(),
    }
  }
  return { ...{ boards, changes, meetings, rooms, windowOf }, run: runtime.runPromise, close: () => runtime.dispose() }
}
