import { type Area, ifReads, isRefusal, type OfficeWish, refuse } from '@agent-whiteboard/engine'
import { Cause, Context, Deferred, Duration, Effect, Exit, Layer, RcRef, Schema } from 'effect'
import { type Fails, isRefused, orRefuse, refused } from '../data/refusals.ts'
import { emptyLine, type FairLine, joinLine, leaveLine, nextInLine } from '../rules/fair-line.ts'
import { fileKind } from '../rules/file-kinds.ts'
import {
  answers,
  type Cut,
  type FileAsked,
  type FileMade,
  type Findings,
  type Job,
  type Kind,
  type OfficeRead,
  type Picture,
  Said,
} from '../rules/looks.ts'
import { drawingProcess } from './drawing-process.ts'

/** How long one job may take. A test brings less. */
export const Patience = Context.Reference<Duration.Duration>('whiteboard/Patience', {
  defaultValue: () => Duration.seconds(20),
})
const restsAfter = '5 minutes'

/** What a person or an agent can do when a job was too much. */
const advice: Readonly<Record<Kind, string>> = {
  picture: 'Look at a smaller region of the board',
  check: 'A check always goes through the whole board. Look at parts of it with look_at_board instead',
  cut: 'Crop a copy in another program and put it in its place with replacePicture',
  file: 'Export some of the frames, and the rest in other files',
  office: 'Choose fewer slides or a smaller part of the file',
}

/** What the process said is no answer to what it was asked. */
class Nonsense extends Schema.TaggedError<Nonsense, { readonly brand: unique symbol }>()('Nonsense', {}) {}

interface Asked {
  /** Fetched when it is the turn of the job, because many large ones can wait: `atItsTurn`. */
  readonly board: Effect.Effect<Uint8Array, Fails>
  readonly region?: Area | undefined
  readonly ids?: readonly string[] | undefined
}
/**
 * Draws and checks boards in a second process, one at a time. People take turns, however many jobs each of them has
 * waiting. A very large board can take long and a broken picture can crash the drawing library, and neither may hold up
 * the people who are working.
 */
export class Looks extends Context.Service<
  Looks,
  {
    readonly picture: (person: string, job: Asked & { readonly size: number }) => Effect.Effect<Picture, Fails>
    readonly check: (person: string, job: Asked) => Effect.Effect<Findings, Fails>
    readonly cut: (person: string, job: Pick<Asked, 'board'> & { readonly frame: string }) => Effect.Effect<Cut, Fails>
    /** A file of the board to take away. */
    readonly file: (
      person: string,
      job: Asked & FileAsked & { readonly title: string },
    ) => Effect.Effect<FileMade, Fails>
    /** What is in a Word, Excel or PowerPoint file, as frames. */
    readonly office: (
      person: string,
      job: { readonly office: Uint8Array; readonly wish: OfficeWish },
    ) => Effect.Effect<OfficeRead, Fails>
  }
>()('whiteboard/Looks') {
  static readonly layer = Layer.effect(
    Looks,
    Effect.gen(function* () {
      const patience = yield* Patience,
        scope = yield* Effect.scope,
        context = yield* Effect.context<never>(),
        process = yield* RcRef.make({ acquire: drawingProcess, idleTimeToLive: restsAfter })
      /** Each waiting job does itself, and tells whoever waits for it. */
      let line: FairLine<Effect.Effect<void>> = emptyLine,
        count = 0,
        isStopping = false
      /** Each tells somebody who waits that there will be no answer. */
      const unanswered = new Set<Effect.Effect<unknown>>(),
        stopping = refused('unsupported', 'The server is stopping')

      const wentWrong = (kind: Kind) => refused('unsupported', `This went wrong on the server. ${advice[kind]}`)
      const tooMuch = (kind: Kind, why: string) => refused('too_large', `${why}, so it was stopped. ${advice[kind]}`)

      /** The process that is there, or a new one if that has ended. */
      const aProcess = Effect.gen(function* () {
        const before = yield* RcRef.get(process)
        if (before.isWell()) return before
        yield* RcRef.invalidate(process)
        return yield* RcRef.get(process)
      })
      /** What the process makes of a job. One that did not answer properly is ended, and the next job gets a new one. */
      const work = <S extends Schema.ConstraintDecoder<unknown>>(job: Job, shape: S) =>
        Effect.gen(function* () {
          const number = ++count,
            { ask } = yield* aProcess,
            said = ifReads(Said, yield* ask({ number, job }))
          if (said?.number !== number) return yield* new Nonsense()
          if ('refused' in said) return refuse(said.refused, said.message)
          const value: S['Type'] | undefined = ifReads(shape, said.value)
          return value === undefined ? yield* new Nonsense() : value
        }).pipe(
          Effect.timeout(patience),
          Effect.onError(() => RcRef.invalidate(process)),
          Effect.scoped,
          Effect.catchTags({
            TimeoutError: () => tooMuch(job.kind, `This took longer than ${Duration.toSeconds(patience)} seconds`),
            Broken: ({ hasNoMemory }) =>
              hasNoMemory ? tooMuch(job.kind, 'This needs more memory than there is for one job') : wentWrong(job.kind),
            Nonsense: () =>
              Effect.andThen(Effect.logError('A job got an answer that cannot be read'), wentWrong(job.kind)),
          }),
          Effect.flatMap((given) => orRefuse(given)),
        )

      /** Others wait behind this job, so one whose board cannot be read is refused, whatever broke, and the log says what. */
      const openedFor =
        (kind: Kind) =>
        (ready: Effect.Effect<Job, Fails>): Effect.Effect<Job, Fails> =>
          Effect.flatMap(Effect.exit(ready), (exit) =>
            Exit.isSuccess(exit) || isRefused(Cause.squash(exit.cause)) || Cause.hasInterruptsOnly(exit.cause)
              ? exit
              : Effect.andThen(Effect.logError('Could not open a board for a job:', exit.cause), wentWrong(kind)),
          )

      /** The next job. It counts as being done from this moment. */
      const next = (): Effect.Effect<void> | undefined => {
        const [job, later] = nextInLine(line)
        line = later
        return job
      }
      const serve = Effect.fnUntraced(function* (first: Effect.Effect<void> | undefined) {
        for (let job = first; job !== undefined; job = next()) yield* job
      })
      const ask = Effect.fnUntraced(function* <S extends Schema.ConstraintDecoder<unknown>>(
        person: string,
        kind: Kind,
        shape: S,
        ready: Effect.Effect<Job, Fails>,
      ): Effect.fn.Return<S['Type'], Fails> {
        if (isStopping) return yield* stopping
        const done = yield* Deferred.make<S['Type'], Fails>(),
          giveUp = Deferred.complete(done, stopping),
          around = yield* Effect.context<never>()
        const job = ready.pipe(
          Effect.provideContext(around),
          openedFor(kind),
          Effect.flatMap((job) => work(job, shape)),
          // However this one ends, the others get their turn.
          Effect.exit,
          Effect.flatMap((exit) => Deferred.done(done, exit)),
          Effect.asVoid,
        )
        const joined = joinLine(line, person, job)
        if (isRefusal(joined)) return yield* orRefuse(joined)
        line = joined
        // It does not end with whoever came first, and has nothing of theirs.
        if (line.serving === undefined)
          yield* Effect.forkIn(
            Effect.updateContext(serve(next()), (_: Context.Context<never>) => context),
            scope,
            { startImmediately: true },
          )
        unanswered.add(giveUp)
        return yield* Deferred.await(done).pipe(
          Effect.ensuring(Effect.sync(() => unanswered.delete(giveUp))),
          // One that has begun goes on to its end.
          Effect.onInterrupt(() =>
            Effect.sync(() => {
              line = leaveLine(line, person, job)
            }),
          ),
        )
      })
      // Before the process ends, so that nobody hears that their job was too much.
      yield* Effect.addFinalizer(() => {
        isStopping = true
        return Effect.all([...unanswered], { discard: true, concurrency: 1 })
      })

      return Looks.of({
        picture: (person, { board, ...job }) =>
          ask(
            person,
            'picture',
            answers.picture,
            Effect.map(board, (board) => ({ ...job, board, kind: 'picture' })),
          ),
        check: (person, { board, ...job }) =>
          ask(
            person,
            'check',
            answers.check,
            Effect.map(board, (board) => ({ ...job, board, kind: 'check' })),
          ),
        cut: (person, { board, ...job }) =>
          ask(
            person,
            'cut',
            answers.cut,
            Effect.map(board, (board) => ({ ...job, board, kind: 'cut' })),
          ),
        file: (person, { board, ...job }) =>
          ask(
            person,
            'file',
            answers.file,
            Effect.map(board, (board) => ({ ...job, board, kind: 'file' })),
          ).pipe(Effect.map((made) => ({ ...made, ...fileKind(job.title, job.format) }))),
        office: (person, job) => ask(person, 'office', answers.office, Effect.succeed({ ...job, kind: 'office' })),
      })
    }),
  )
}
