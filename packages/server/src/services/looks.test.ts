import { Context, Deferred, Effect, Exit, Fiber, Layer, Logger, Scope } from 'effect'
import { TestClock } from 'effect/testing'
import { expect, test } from 'vitest'
import { NotThere } from '../data/refusals.ts'
import { DrawingProgram } from './drawing-process.ts'
import { Looks } from './looks.ts'

const misbehaving = new URL('../process/misbehaving.testing.ts', import.meta.url)
/** The service with a process that does what a job says, on a clock that the test moves. `stop` ends the server. */
const opened = Effect.gen(function* () {
  const logged: string[] = [],
    // The clock of the test says that it stands still.
    heard = (said: string) => void (said.startsWith('A test is using time') || logged.push(said)),
    logs = Logger.layer([Logger.make(({ message }) => heard(String(message)))]),
    scope = yield* Effect.acquireRelease(Scope.make(), (one) => Scope.close(one, Exit.void)),
    given = Layer.mergeAll(Layer.succeed(DrawingProgram, misbehaving), logs),
    looks = Context.get(yield* Layer.buildWithScope(Layer.provide(Looks.layer, given), scope), Looks),
    fetched: string[] = []
  const cut = (person: string, frame: string) =>
    looks.cut(person, {
      frame,
      board: Effect.sync(() => {
        fetched.push(`${person} ${frame}`)
        return new Uint8Array([1])
      }),
    })
  /** What the process says about itself. */
  const about = Effect.map(cut('u_about', 'about'), ({ alt }) => JSON.parse(alt ?? ''))
  return { looks, cut, about, fetched, logged, stop: Scope.close(scope, Exit.void) }
})
const run = (work: Effect.Effect<unknown, unknown, Scope.Scope>) =>
  Effect.runPromise(Effect.scoped(work).pipe(Effect.provide(TestClock.layer())))
const isThere = (pid: number): boolean => {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}
const ended = (pid: number) => Effect.promise(() => expect.poll(() => isThere(pid), { timeout: 10_000 }).toBe(false))

test('the process that reads files of strangers gets no settings of the server, and only so much memory', () => {
  process.env['SECRET_OF_THE_SERVER'] = 'plum'
  return run(
    Effect.gen(function* () {
      const { about } = yield* opened,
        { env, arguments: given } = yield* about
      expect(JSON.stringify(env)).not.toContain('plum')
      expect(Object.keys(env).filter((name) => !/^(?:NODE_CHANNEL_|__CF)/.test(name))).toEqual([])
      expect(given).toEqual(['--max-old-space-size=1024'])
    }),
  ).finally(() => delete process.env['SECRET_OF_THE_SERVER'])
})

test('a process that hangs is ended after 20 seconds, and the next job gets another one', () =>
  run(
    Effect.gen(function* () {
      const { cut, about } = yield* opened,
        { pid } = yield* about,
        hanging = yield* Effect.forkChild(Effect.flip(cut('u_1', 'hangs')), { startImmediately: true })
      yield* TestClock.adjust('19999 millis')
      expect(hanging.pollUnsafe()).toBeUndefined()
      expect(isThere(pid)).toBe(true)
      yield* TestClock.adjust('1 millis')
      expect(yield* Fiber.join(hanging)).toMatchObject({
        code: 'too_large',
        message:
          'This took longer than 20 seconds, so it was stopped. Crop a copy in another program and put it in its place with replacePicture',
      })
      yield* ended(pid)
      expect((yield* about).pid).not.toBe(pid)
    }),
  ))

test('whoever asks too much of the memory hears so, and the others get their pictures', { timeout: 60_000 }, () =>
  run(
    Effect.gen(function* () {
      const { cut, about } = yield* opened,
        full = yield* Effect.forkChild(Effect.flip(cut('u_1', 'is full')), { startImmediately: true }),
        other = yield* Effect.forkChild(about, { startImmediately: true })
      expect(yield* Fiber.join(full)).toMatchObject({
        code: 'too_large',
        message: expect.stringContaining('This needs more memory than there is for one job, so it was stopped.'),
      })
      expect(yield* Fiber.join(other)).toHaveProperty('pid')
    }),
  ),
)

test('nothing that the process says is believed unless it fits what was asked', () =>
  run(
    Effect.gen(function* () {
      const { cut, about, logged } = yield* opened,
        strange = ['talks nonsense', 'gives another shape', 'refuses in its own way', 'answers another job']
      for (const how of [...strange, 'ends'])
        expect(yield* Effect.flip(cut('u_1', how)), how).toMatchObject({
          code: 'unsupported',
          message: expect.stringMatching(/^This went wrong on the server\. Crop a copy/),
        })
      expect(logged).toEqual(strange.map(() => 'A job got an answer that cannot be read'))
      expect(yield* about).toHaveProperty('pid')
    }),
  ))

test('what the process says when nobody asked is not taken for the answer to the next job', () =>
  run(
    Effect.gen(function* () {
      const { cut, about } = yield* opened,
        { pid } = yield* about
      expect(yield* cut('u_1', 'says more later')).toMatchObject({ alt: 'first' })
      yield* ended(pid)
      expect((yield* about).pid).not.toBe(pid)
    }),
  ))

test('the process rests after five minutes without a job', () =>
  run(
    Effect.gen(function* () {
      const { about } = yield* opened,
        { pid } = yield* about
      yield* TestClock.adjust('299 seconds')
      expect((yield* about).pid).toBe(pid)
      yield* TestClock.adjust('299 seconds')
      expect(isThere(pid)).toBe(true)
      yield* TestClock.adjust('1 seconds')
      yield* ended(pid)
      expect((yield* about).pid).not.toBe(pid)
    }),
  ))

test('when the server stops, everybody who waits hears it and the process ends', () =>
  run(
    Effect.gen(function* () {
      const { cut, about, fetched, logged, stop } = yield* opened,
        { pid } = yield* about,
        asked = ['u_1', 'u_1', 'u_2'].map((person) => Effect.flip(cut(person, 'hangs')))
      const waiting = yield* Effect.forEach(asked, (one) => Effect.forkChild(one, { startImmediately: true }))
      yield* Effect.promise(() => expect.poll(() => fetched).toContain('u_1 hangs'))
      // Whoever handles a request does not end when its sender leaves.
      const handling = Effect.uninterruptible(Effect.flip(cut('u_3', 'hangs')))
      waiting.push(yield* Effect.forkChild(handling, { startImmediately: true }))
      yield* stop
      const stopping = { code: 'unsupported', message: 'The server is stopping' }
      for (const one of waiting) expect(yield* Fiber.join(one)).toMatchObject(stopping)
      yield* ended(pid)
      expect(yield* Effect.flip(cut('u_3', 'about'))).toMatchObject(stopping)
      expect(fetched).toEqual(['u_about about', 'u_1 hangs'])
      expect(logged).toEqual([])
    }),
  ))

test('twenty jobs wait at most, three of one person, and whoever leaves makes room', () =>
  run(
    Effect.gen(function* () {
      const { cut, fetched } = yield* opened,
        ask = (person: string) => Effect.forkChild(Effect.exit(cut(person, 'hangs')), { startImmediately: true })
      const people = Array.from({ length: 7 }, (_, at) => `u_${at}`),
        jobs = yield* Effect.forEach([...people, ...people, ...people], ask)
      expect(yield* Effect.flip(cut('u_0', 'about'))).toMatchObject({
        code: 'too_many',
        message: '3 of your pictures, files and checks are still being made. Wait for them first',
      })
      const full = { code: 'too_many', message: expect.stringContaining('Many people are waiting') }
      expect(yield* Effect.flip(cut('u_new', 'about'))).toMatchObject(full)
      const [, , third] = jobs
      if (third !== undefined) yield* Fiber.interrupt(third)
      yield* ask('u_new')
      expect(yield* Effect.flip(cut('u_late', 'about'))).toMatchObject(full)
      expect(fetched).toEqual(['u_0 hangs'])
      // Whoever has the turn and leaves does not take it from the others.
      const [first] = jobs
      if (first !== undefined) yield* Fiber.interrupt(first)
      yield* TestClock.adjust('20 seconds')
      expect(fetched).toEqual(['u_0 hangs', 'u_1 hangs'])
    }),
  ))

test('a board that is gone by its turn is refused in its own words, and one that breaks says no more than that', () =>
  run(
    Effect.gen(function* () {
      const { looks, about, logged } = yield* opened,
        gone = new NotThere({ message: 'There is no such board' }),
        turn = yield* Deferred.make<void>()
      const slow = yield* Effect.forkChild(
        Effect.flip(looks.check('u_1', { board: Effect.andThen(Deferred.await(turn), Effect.fail(gone)) })),
        { startImmediately: true },
      )
      const broken = yield* Effect.forkChild(
          Effect.flip(looks.check('u_2', { board: Effect.die(new Error('No snapshot')) })),
          { startImmediately: true },
        ),
        last = yield* Effect.forkChild(about, { startImmediately: true })
      yield* Deferred.succeed(turn, undefined)
      expect(yield* Fiber.join(slow)).toEqual(gone)
      expect(yield* Fiber.join(broken)).toMatchObject({
        code: 'unsupported',
        message: expect.stringMatching(/^This went wrong on the server\. A check always goes/),
      })
      expect(yield* Fiber.join(last)).toHaveProperty('pid')
      expect(logged).toEqual([expect.stringContaining('Could not open a board for a job:')])
    }),
  ))
