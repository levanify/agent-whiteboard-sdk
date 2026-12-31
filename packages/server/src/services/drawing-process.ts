import { type ChildProcess, fork } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { Context, Effect, Schema, type Scope } from 'effect'
import type { SentJob } from '../rules/looks.ts'

/** The program that the second process runs. A test brings one that misbehaves. */
export const DrawingProgram = Context.Reference<URL>('whiteboard/DrawingProgram', {
  defaultValue: () => new URL('../process/main.ts', import.meta.url),
})
/** It ended while it had a job, or the job could not be handed over. */
export class Broken extends Schema.TaggedError<Broken, { readonly brand: unique symbol }>()('Broken', {
  hasNoMemory: Schema.Boolean,
}) {}

export interface DrawingProcess {
  /** Whether it can be asked. It can end by itself, and one that speaks without being asked is not asked again. */
  readonly isWell: () => boolean
  /** What it says next, whatever that is. One job at a time. */
  readonly ask: (job: SentJob) => Effect.Effect<unknown, Broken>
}
/**
 * A second process that draws, until the scope closes. It gets no settings of the server, only what each job brings,
 * and it does not keep the server from ending.
 */
export const drawingProcess: Effect.Effect<DrawingProcess, never, Scope.Scope> = Effect.gen(function* () {
  const program = yield* DrawingProgram
  type Hears = (said: Effect.Effect<unknown, Broken>) => void
  let isWell = true,
    asked: Hears | undefined
  /** Whoever asked hears one thing, and nobody hears what comes after it. */
  const tell = (said: Effect.Effect<unknown, Broken>) => {
    const hears = asked
    // First, because whoever hears it may ask the next thing at once.
    asked = undefined
    hears?.(said)
  }
  const start = (): ChildProcess => {
    const worker = fork(fileURLToPath(program), {
      env: {},
      execArgv: ['--max-old-space-size=1024'],
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    })
    const gone = (hasNoMemory: boolean) => {
      isWell = false
      tell(Effect.fail(new Broken({ hasNoMemory })))
    }
    worker
      // A process that has no memory left is ended by a signal. One that met something it cannot do ends by itself.
      .on('exit', (code) => gone(code === null))
      .on('error', () => gone(false))
      .on('message', (said) => {
        if (asked !== undefined) return tell(Effect.succeed(said))
        isWell = false
        worker.kill('SIGKILL')
      })
    worker.unref()
    worker.channel?.unref()
    return worker
  }
  const worker = yield* Effect.acquireRelease(Effect.sync(start), (one) => Effect.sync(() => one.kill('SIGKILL')))
  return {
    isWell: () => isWell,
    ask: (job) =>
      Effect.callback<unknown, Broken>((resume) => {
        asked = resume
        worker.send(job, (error) => {
          if (error !== null) resume(Effect.fail(new Broken({ hasNoMemory: false })))
        })
        return Effect.sync(() => {
          if (asked === resume) asked = undefined
        })
      }),
  }
})
