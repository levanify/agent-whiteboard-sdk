import { Effect, Fiber, Stream } from 'effect'
import { expect, test } from 'vitest'
import { crew } from './crew.ts'
import { NotAllowed } from './data/refusals.ts'
import { Rooms as OldRooms } from './live.ts'
import { Looks as OldLooks } from './looks.ts'
import { fromOld, Looks, Rooms } from './moving.ts'
import { openedBoards } from './opened.testing.ts'

test('what is still old answers in the shape that it will have', async () => {
  const { boards, meetings, crowd, ann, id, signUp, close, ...parts } = await openedBoards(
      crew('http://localhost:4400'),
    ),
    old = { ...parts, boards, meetings, crowd },
    rooms = new OldRooms(boards, meetings, crowd),
    looks = new OldLooks(),
    bob = await signUp('bob')
  const program = Effect.gen(function* () {
    const { join, peopleOn, signedOut } = yield* Rooms,
      heard: string[] = []
    const who = { session: 's', now: Effect.succeed(ann) }
    const window = yield* join(who, ann, id, 0).pipe(
      Stream.runForEach(({ kind }) => Effect.sync(() => heard.push(kind))),
      Effect.forkChild,
    )
    yield* Effect.promise(() => expect.poll(() => heard).toContain('members'))
    expect([...(yield* peopleOn(id))]).toEqual([ann.person.id])
    yield* signedOut('s')
    yield* Fiber.join(window)
    expect(heard.at(-1)).toBe('closed')

    const left = yield* Effect.forkChild(Stream.runDrain(join(who, ann, id, 0)))
    yield* Effect.promise(() => expect.poll(() => rooms.peopleOn(id).size).toBe(1))
    yield* Fiber.interrupt(left)
    expect((yield* peopleOn(id)).size).toBe(0)

    const { check } = yield* Looks,
      no = new NotAllowed({ message: 'Not you' })
    expect(yield* Effect.flip(check(bob.person.id, { board: Effect.fail(no) }))).toEqual(no)
  })
  await Effect.runPromise(Effect.provide(program, fromOld({ ...old, rooms, looks })))
  rooms.close()
  looks.close()
  await close()
})
