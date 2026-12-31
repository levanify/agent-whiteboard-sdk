/**
 * Only while the server moves: the services that are still classes with promises, in the shape that they will have.
 * Each one gets a file of its own in `services/`, with the same name and the same methods, and then leaves this one.
 * The edges are written against these.
 */
import { AccessError } from '@agent-access/client'
import { AccessRefused, AccessUnreachable } from '@agent-access/client/effect'
import { type Here, type LiveEvent, type Refusal, refuse, type SentReaction } from '@agent-whiteboard/engine'
import { Cause, Context, Effect, Exit, Layer, Stream } from 'effect'
import { type Fails, isRefused, orRefuse } from './data/refusals.ts'
import type { Asked as FileAsked, FileMade } from './exports.ts'
import { importInto, openBoardFile } from './imports.ts'
import { Line } from './line.ts'
import type { Rooms as OldRooms } from './live.ts'
import type { Area, Cut, Findings, OfficeRead, Looks as OldLooks, Picture } from './looks.ts'
import type { OldParts } from './old-core.ts'
import type { Actor } from './rules/people.ts'
import { takeFile } from './take-file.ts'

/** Asks who sent the request that opened a line. Nobody, once they have signed out or their account has ended. */
export interface Who {
  /** The same for all windows of one browser. */
  readonly session: string
  readonly now: Effect.Effect<Actor | undefined, Fails>
}
export class Rooms extends Context.Service<
  Rooms,
  {
    /**
     * How things are now, every change after this revision, and all that follows. It ends after `closed`. Whoever stops
     * reading has left.
     */
    readonly join: (who: Who, actor: Actor, board: string, after: number) => Stream.Stream<LiveEvent, Fails>
    /** Asks again who everybody is, and ends the line of whoever has signed out or lost the board. */
    readonly check: Effect.Effect<void>
    readonly signedOut: (session: string) => Effect.Effect<void>
    readonly here: (actor: Actor, board: string, connection: string, here: Here) => Effect.Effect<void, Fails>
    readonly react: (actor: Actor, board: string, reacted: typeof SentReaction.Type) => Effect.Effect<void, Fails>
    readonly gather: (actor: Actor, board: string, connection: string) => Effect.Effect<void, Fails>
    /** Gives who saw it. */
    readonly agentReacts: (
      actor: Actor,
      board: string,
      asked: Omit<typeof SentReaction.Type, 'connection'>,
    ) => Effect.Effect<readonly string[], Fails>
    /** Gives who was asked. */
    readonly agentGathers: (actor: Actor, board: string, area: Area) => Effect.Effect<readonly string[], Fails>
    /** The IDs of the people who have the board open. Callers have checked access. */
    readonly peopleOn: (board: string) => Effect.Effect<ReadonlySet<string>>
    /** Shows an agent beside the people, under its own name, and gives the name of its place. */
    readonly agentAt: (board: string, id: string, name: string, here?: Here) => Effect.Effect<string>
  }
>()('whiteboard/Rooms') {}

interface Asked {
  /** Fetched when it is the turn of the job, because many large ones can wait: `atItsTurn`. */
  readonly board: Effect.Effect<Uint8Array, Fails>
  readonly region?: Area | undefined
  readonly ids?: readonly string[] | undefined
}
/** Draws and checks boards in a second process, one at a time. People take turns. */
export class Looks extends Context.Service<
  Looks,
  {
    readonly picture: (person: string, job: Asked & { readonly size: number }) => Effect.Effect<Picture, Fails>
    readonly check: (person: string, job: Asked) => Effect.Effect<Findings, Fails>
    readonly cut: (person: string, job: Pick<Asked, 'board'> & { readonly frame: string }) => Effect.Effect<Cut, Fails>
    readonly file: (
      person: string,
      job: Asked & FileAsked & { readonly title: string },
    ) => Effect.Effect<FileMade, Fails>
    readonly office: (person: string, job: Parameters<OldLooks['office']>[1]) => Effect.Effect<OfficeRead, Fails>
  }
>()('whiteboard/Looks') {}

type Open = typeof openBoardFile
type Into = typeof importInto
type Gives<F extends (...given: never[]) => unknown> = Exclude<Awaited<ReturnType<F>>, Refusal>
/** What goes from a file to a board and back. */
export class BoardFiles extends Context.Service<
  BoardFiles,
  {
    /** A file of a board for somebody who may see it. It says that it has no private notes. */
    readonly take: (actor: Actor, board: string, asked: FileAsked) => Effect.Effect<FileMade, Fails>
    /** Makes a new board from the text of a board file. Nobody but this person can open it. */
    readonly open: (actor: Actor, text: string, place?: Parameters<Open>[3]) => Effect.Effect<Gives<Open>, Fails>
    /** Puts a drawing, a table or an Office file on a board as one change. */
    readonly into: (actor: Actor, board: string, asked: Parameters<Into>[3]) => Effect.Effect<Gives<Into>, Fails>
  }
>()('whiteboard/BoardFiles') {}

/** What an old method gives, as an effect. */
const moved = <T>(work: () => T | Promise<T>): Effect.Effect<Exclude<Awaited<T>, Refusal>, Fails> =>
  Effect.flatMap(
    Effect.tryPromise({ try: async () => await work(), catch: (error) => error }).pipe(
      Effect.catch((error) => {
        if (!(error instanceof AccessError)) return Effect.die(error)
        const { code, message } = error
        return Effect.fail(
          code === 'upstream' ? new AccessUnreachable({ message }) : new AccessRefused({ code, message }),
        )
      }),
    ),
    (given) => orRefuse(given),
  ) as Effect.Effect<Exclude<Awaited<T>, Refusal>, Fails>
/** The same, where nothing is refused. */
const sure = <T>(work: () => T | Promise<T>): Effect.Effect<T> => Effect.promise(async () => work())

/** The board of a job as the old class asks for it. Our refusals are values there. */
const asOld = ({ board, ...job }: Asked) => ({
  ...job,
  board: async () => {
    const got = await Effect.runPromiseExit(board)
    if (Exit.isSuccess(got)) return got.value
    const error = Cause.squash(got.cause)
    if (isRefused(error)) return refuse(error.code, error.message)
    throw error
  },
})
const roomsFrom = (rooms: OldRooms, { boards }: OldParts): Rooms['Service'] => ({
  join: (who, actor, board, after) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const line = new Line(after, (revision) => boards.changeAfter(board, revision)),
          now = () => Effect.runPromise(who.now)
        yield* Effect.acquireRelease(
          moved(() => rooms.join({ session: who.session, now }, actor, board, (event) => line.put(event))),
          (seat) =>
            Effect.sync(() => {
              line.end()
              seat.leave()
            }),
        )
        return Stream.fromEffectRepeat(sure(() => line.next(20_000))).pipe(
          Stream.filter((event) => event !== undefined),
          Stream.takeUntil(({ kind }) => kind === 'closed'),
        )
      }),
    ),
  check: sure(() => rooms.check()),
  signedOut: (session) => sure(() => rooms.signedOut(session)),
  here: (...given) => moved(() => rooms.here(...given)),
  react: (...given) => moved(() => rooms.react(...given)),
  gather: (...given) => moved(() => rooms.gather(...given)),
  agentReacts: (...given) => moved(() => rooms.agentReacts(...given)),
  agentGathers: (...given) => moved(() => rooms.agentGathers(...given)),
  peopleOn: (board) => sure(() => rooms.peopleOn(board)),
  agentAt: (...given) => sure(() => rooms.agentAt(...given)),
})
const looksFrom = (looks: OldLooks): Looks['Service'] => ({
  picture: (person, { size, ...job }) => moved(() => looks.picture(person, { ...asOld(job), size })),
  check: (person, job) => moved(() => looks.check(person, asOld(job))),
  cut: (person, { board, frame }) => moved(() => looks.cut(person, { ...asOld({ board }), frame })),
  file: (person, { board, ...job }) => moved(() => looks.file(person, { ...job, ...asOld({ board }) })),
  office: (person, job) => moved(() => looks.office(person, job)),
})
const boardFilesFrom = (parts: OldParts & { readonly looks: OldLooks }): BoardFiles['Service'] => ({
  take: (actor, board, asked) => moved(() => takeFile(parts, actor, board, asked)),
  open: (actor, text, place) => moved(() => openBoardFile(parts.boards, actor, text, place)),
  into: (actor, board, asked) => moved(() => importInto(parts, actor, board, asked)),
})
/** The old classes in the place of the services that are not there yet. */
export const fromOld = (parts: OldParts & { readonly looks: OldLooks; readonly rooms: OldRooms }) =>
  Layer.mergeAll(
    Layer.succeed(Rooms, roomsFrom(parts.rooms, parts)),
    Layer.succeed(Looks, looksFrom(parts.looks)),
    Layer.succeed(BoardFiles, boardFilesFrom(parts)),
  )
