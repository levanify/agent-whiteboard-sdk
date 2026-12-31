import { Files } from '@agent-kit/database/effect'
import { Effect, Layer } from 'effect'
import { TestClock } from 'effect/testing'
import { afterEach, expect, test, vi } from 'vitest'
import { sweeping } from './effect.ts'
import { toErrors } from './logs.ts'

afterEach(() => void vi.restoreAllMocks())

test('the bucket is cleared up every hour, also after it could not be reached', async () => {
  const logged = vi.spyOn(console, 'error').mockReturnValue()
  let tried = 0
  const sweep = Effect.suspend(() =>
      ++tried === 2 ? Effect.die(new Error('No answer from storage')) : Effect.succeed(0),
    ),
    never = Effect.die('Only a sweep was asked for'),
    files = Files.of({ sweep, upload: () => never, read: () => never, remove: () => never })
  await Effect.gen(function* () {
    yield* TestClock.adjust('59 minutes')
    expect(tried).toBe(0)
    for (const times of [1, 2, 3]) {
      yield* TestClock.adjust('1 hour')
      expect(tried).toBe(times)
    }
  }).pipe(
    Effect.provide(
      sweeping.pipe(
        Layer.provide(Layer.succeed(Files, files)),
        Layer.provideMerge(toErrors),
        Layer.provideMerge(TestClock.layer()),
      ),
    ),
    Effect.scoped,
    Effect.runPromise,
  )
  expect(logged.mock.calls.map((said) => said.map(String))).toEqual([
    ['Clearing up the bucket failed:', 'Error: No answer from storage'],
  ])
})
