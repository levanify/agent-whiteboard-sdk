/**
 * Only until the edges have moved: the service that draws, with promises, for them and for tests. Nothing new is
 * written against this.
 */
import type { Refusal } from '@agent-whiteboard/engine'
import { Context, Duration, Effect, Exit, Layer, Scope } from 'effect'
import type { Cut, FileAsked, FileMade, Findings, Jobs, OfficeRead, Picture } from './data/looks.ts'
import { type Fails, orRefuse } from './data/refusals.ts'
import { toErrors } from './logs.ts'
import { asPromised } from './old-core.ts'
import { Looks as LooksService, Patience } from './services/looks.ts'

export type { Area } from '@agent-whiteboard/engine'
export type { Cut, Findings, OfficeRead, Picture } from './data/looks.ts'

type Board = () => Uint8Array | Refusal | Promise<Uint8Array | Refusal>
type Asked<Job> = Omit<Job, 'board'> & { readonly board: Board }
const fetched = (board: Board): Effect.Effect<Uint8Array, Fails> =>
  Effect.flatMap(
    Effect.promise(async () => board()),
    (given) => orRefuse(given),
  )

export class Looks {
  readonly #scope = Scope.makeUnsafe()
  readonly #looks: LooksService['Service']
  constructor(patience = 20_000) {
    const given = Layer.merge(Layer.succeed(Patience, Duration.millis(patience)), toErrors),
      built = Layer.buildWithScope(LooksService.layer.pipe(Layer.provide(given)), this.#scope)
    this.#looks = Context.get(Effect.runSync(built), LooksService)
  }
  async #ask<A>(work: (looks: LooksService['Service']) => Effect.Effect<A, Fails>): Promise<A | Refusal> {
    return asPromised(await Effect.runPromiseExit(work(this.#looks)))
  }
  readonly picture = (person: string, { board, ...job }: Asked<Jobs['picture']>): Promise<Picture | Refusal> =>
    this.#ask((looks) => looks.picture(person, { ...job, board: fetched(board) }))
  readonly check = (person: string, { board, ...job }: Asked<Jobs['check']>): Promise<Findings | Refusal> =>
    this.#ask((looks) => looks.check(person, { ...job, board: fetched(board) }))
  readonly cut = (person: string, { board, ...job }: Asked<Jobs['cut']>): Promise<Cut | Refusal> =>
    this.#ask((looks) => looks.cut(person, { ...job, board: fetched(board) }))
  readonly file = (
    person: string,
    { board, ...job }: Asked<FileAsked & { readonly title: string }>,
  ): Promise<FileMade | Refusal> => this.#ask((looks) => looks.file(person, { ...job, board: fetched(board) }))
  readonly office = (person: string, job: Jobs['office']): Promise<OfficeRead | Refusal> =>
    this.#ask((looks) => looks.office(person, job))
  readonly close = (): void => {
    void Effect.runPromise(Scope.close(this.#scope, Exit.void))
  }
}
