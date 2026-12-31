import type { DatabaseError } from '@agent-kit/database/effect'
import {
  atLeast,
  type BoardReader,
  boardSwap,
  board as boardType,
  Change,
  type Context as EditContext,
  type Guard,
  mustBe,
  type RawEdit,
  type Refusal,
  type Role,
  refuse,
  type SentChange,
  type SentUndo,
} from '@agent-whiteboard/engine'
import { Context, Effect, Layer, Result } from 'effect'
import { type Fails, orRefuse, refused } from '../data/refusals.ts'
import { inBatch } from '../rules/batch-refusal.ts'
import { digest, type HistoryPart, lasting, type Past, type Said } from '../rules/changes.ts'
import type { Actor } from '../rules/people.ts'
import { signedByAnother } from '../rules/signed.ts'
import { tooHeavy, type Weight, weightOf } from '../rules/weight.ts'
import { Boards, MostWeight, type OpenTurn } from './boards.ts'
import { ChangeLog } from './change-log.ts'
import { Crowd } from './crowd.ts'
import { NewId } from './ids.ts'
import { attempt, type File, type Held, type Make, OpenBoards } from './open-boards.ts'
import { now } from './time.ts'
import { UploadShelf } from './uploads.ts'

interface Sent {
  readonly changeId: string
  readonly connection: string
  readonly says: string
  readonly undoes?: readonly string[] | undefined
  /** What an agent asked for. Changes of the page and older ones are saved without it. */
  readonly asked?: string | undefined
}
/** Named edits, as an agent writes them. */
export interface Edited {
  readonly changeId: string
  readonly says: string
  readonly edits: readonly RawEdit[]
  readonly baseRevision: number
  /** What was wanted, where the edits have new IDs or places each time. */
  readonly asked?: unknown
}

export const mostFrames = 20_000
/** What the pictures that one change places take together. All that a person can have uploaded fits. */
const mostPlaced = 40 * 1024 * 1024
const overtaken = (name: string) =>
  refuse('changed_since', `${name} changed this in the meantime. Look at it again first`)
const connectionOf = (actor: Actor) => (actor.via === 'agent' ? actor.identity.agent.id : null)

const roleFor = (edits: readonly { readonly edit: string }[], may: Role): Refusal | undefined => {
  for (const { edit } of edits) {
    const needs = boardType.listed(edit)?.role ?? 'editor'
    if (!atLeast(may, needs)) return refuse('not_allowed', `You are ${may} of this board, and ${edit} needs ${needs}`)
  }
  return undefined
}
/** Refuses what meets a change that this author had not seen yet. */
const guard = (file: File, since: readonly Past[], own: (change: Past) => boolean): Guard => {
  const others = lasting(since).filter((change) => !own(change))
  return {
    allow: (touches) => {
      const met = others.find((change) => file.clashes(touches, change.recorded.touched))
      return met === undefined ? undefined : overtaken(met.byName)
    },
  }
}
/** Says who was first. The person may have made this change hours ago, without a connection. */
const inTheMeantime = (refusal: Refusal, since: readonly Past[], own: (change: Past) => boolean): Refusal => {
  if (refusal.refused !== 'changed_since' && refusal.refused !== 'deleted') return refusal
  const names = new Set(since.filter((change) => !own(change)).map((change) => change.byName))
  if (names.size === 0) return refusal
  if (refusal.refused === 'deleted') return refuse('deleted', 'This is not on the board any more')
  const [first = 'Somebody', second] = names,
    isNamed = [...names].some((name) => refusal.message === overtaken(name).message)
  return isNamed ? refusal : overtaken(second === undefined ? first : 'Somebody')
}

/**
 * What is done on a board, as changes that are saved one after the other. Nobody hears of a change before it is saved,
 * and the board in memory gets it only then.
 */
export class Changes extends Context.Service<
  Changes,
  {
    /** A change that a browser worked out on its own copy. */
    readonly change: (actor: Actor, board: string, sent: SentChange) => Effect.Effect<Change, Fails>
    readonly edit: (actor: Actor, board: string, edited: Edited) => Effect.Effect<Change, Fails>
    /** Edits that the server worked out, so they may name anybody. They are saved with all else in this turn. */
    readonly put: (
      turn: OpenTurn,
      sent: Pick<SentChange, 'changeId' | 'says' | 'edits'>,
    ) => Effect.Effect<Change, Fails>
    readonly undo: (actor: Actor, board: string, sent: SentUndo) => Effect.Effect<Change, Fails>
    /** Puts the board back as it was, as one new change that can be undone. `latest` is the newest revision the actor saw. */
    readonly restore: (
      actor: Actor,
      board: string,
      asked: { readonly revision: number; readonly changeId: string; readonly latest?: number | undefined },
    ) => Effect.Effect<Change, Fails>
    /** What became of this very request if it was sent before, for whoever has to do much before they can write. */
    readonly sentBefore: (
      actor: Actor,
      board: string,
      sent: { readonly changeId: string; readonly says: string; readonly asked: unknown },
    ) => Effect.Effect<Change | undefined, Fails>
    /** The first change after that revision. Callers have checked access. */
    readonly after: (board: string, revision: number) => Effect.Effect<Change | undefined, DatabaseError>
    /** Without what each change did, which can be large. Callers have checked access. */
    readonly history: (board: string, part?: HistoryPart) => Effect.Effect<readonly Said[], DatabaseError>
  }
>()('whiteboard/Changes') {
  static readonly layer = Layer.effect(
    Changes,
    Effect.gen(function* () {
      const boards = yield* Boards,
        crowd = yield* Crowd,
        log = yield* ChangeLog,
        open = yield* OpenBoards,
        uploads = yield* UploadShelf,
        newId = yield* NewId,
        most = yield* MostWeight
      type Prepare = (turn: OpenTurn, at: string) => Effect.Effect<Make, Fails>

      const tooMuch = (reader: BoardReader, before: Weight): Refusal | undefined =>
        reader.frames.size > mostFrames
          ? refuse('too_large', `A board holds at most ${mostFrames} frames`)
          : tooHeavy(weightOf(reader), most, before)
      /** What was changed after that revision. Whoever works on the board as it is needs no look at the database. */
      const sinceThen = (board: string, { revision }: Held, base: number) =>
        base >= revision ? Effect.succeed<readonly Past[]>([]) : log.since(board, base)
      const settle = (at: string) => ({ now: at, fresh: 'no' as const })

      const earlier = Effect.fnUntraced(function* (
        actor: Actor,
        board: string,
        { changeId, says, undoes = [], asked }: Omit<Sent, 'connection'>,
      ) {
        const before = yield* log.sentAs(board, actor.person.id, changeId)
        if (before === undefined) return undefined
        const { change, agent, asked: then = asked } = before
        if (agent !== null && agent !== connectionOf(actor))
          return yield* refused('invalid', 'Use a new changeId for this connection')
        return change.says === says && change.undoes.join() === undoes.join() && then === asked
          ? change
          : yield* refused('invalid', 'This changeId was used for something else. Give each change an ID of its own')
      })
      const writeIn = Effect.fn('Changes.write')(function* (turn: OpenTurn, sent: Sent, prepare: Prepare) {
        const { actor, board, held, after } = turn,
          { changeId, connection, says, undoes = [], asked } = sent,
          before = yield* earlier(actor, board, sent)
        if (before !== undefined) return before
        const at = yield* now,
          make = yield* prepare(turn, at),
          recorded = yield* orRefuse(attempt(held, make, (reader) => tooMuch(reader, held.weight))),
          revision = held.revision + 1
        const change = mustBe(Change, {
          ...{ id: newId('h_'), revision, changeId, by: actor.person.id, byName: actor.shownAs, via: actor.via },
          ...{ session: connection, at, undoes, says, recorded },
        })
        const trace = actor.via === 'agent' ? actor.trace : null
        yield* log.add(board, change, { connection: connectionOf(actor), trace, asked })
        yield* boards.advance(board, revision, at)
        yield* after(() => {
          const taken = Result.try(() => open.take(board, held, change))
          // It is saved, so people hear of it. The next one reads the board again.
          if (Result.isFailure(taken)) open.drop(board)
          boards.tell(board, { kind: 'changed', change })
          return Result.isFailure(taken) ? Effect.die(taken.failure) : Effect.void
        })
        return change
      })
      const write = (actor: Actor, board: string, sent: Sent, prepare: Prepare) =>
        boards.open(actor, board, 'commenter', (turn) => writeIn(turn, sent, prepare))

      return Changes.of({
        change: (actor, board, sent) =>
          write(
            actor,
            board,
            sent,
            Effect.fnUntraced(function* ({ held, may, about }, at) {
              const since = yield* sinceThen(board, held, sent.baseRevision),
                members = crowd.known(board, about.shares),
                isOwn = (by: Past) => by.by === actor.person.id && by.session === sent.connection
              return (file) => {
                const me = { id: actor.person.id, name: actor.shownAs },
                  no = signedByAnother(file.reader, sent.edits, me, may, members) ?? roleFor(sent.edits, may)
                if (no !== undefined) return no
                const done = file.accept(sent.edits, settle(at), guard(file, since, isOwn))
                return 'refusal' in done ? inTheMeantime(done.refusal, since, isOwn) : done
              }
            }),
          ),
        edit: (actor, board, { changeId, says, edits, baseRevision, asked = edits }) =>
          write(
            actor,
            board,
            { changeId, says, connection: 'agent', asked: digest(asked) },
            Effect.fnUntraced(function* ({ held, may, about }, at) {
              yield* orRefuse(roleFor(edits, may))
              const { revision, weight } = held
              if (baseRevision > revision)
                return yield* refused(
                  'invalid',
                  `This board is at revision ${revision}. Use the revision that read_board gives for it`,
                )
              const since = yield* sinceThen(board, held, baseRevision),
                members = crowd.known(board, about.shares)
              return (file) => {
                let placed = 0,
                  count = file.reader.frames.size
                const context: EditContext = {
                  ids: { next: () => newId('') },
                  author: actor.person.id,
                  authorName: actor.shownAs,
                  isOwner: may === 'owner',
                  members,
                  now: at,
                  upload: (id) => {
                    const picture = uploads.get(actor.person.id, id)
                    placed += picture?.length ?? 0
                    return picture
                  },
                }
                const { allow } = guard(file, since, () => false)
                /** During the change and not only at its end: a few words can place a picture or copy a thousand frames. */
                const tooMuchSoFar = () => {
                  if (placed > mostPlaced)
                    return refuse('too_large', 'Place fewer pictures in one change, at most 40 MB together')
                  const { size } = file.reader.frames
                  if (size === count) return undefined
                  count = size
                  return tooMuch(file.reader, weight)
                }
                const done = file.request(edits, context, settle(at), {
                  allow: (touches, edit, index) => allow?.(touches, edit, index) ?? tooMuchSoFar(),
                })
                return 'refusal' in done ? inBatch(done.refusal, done.index, edits, file.reader) : done
              }
            }),
          ),
        put: (turn, { changeId, says, edits }) =>
          writeIn(turn, { changeId, says, connection: 'server' }, ({ may }, at) =>
            Effect.as(orRefuse(roleFor(edits, may)), (file) => file.accept(edits, settle(at), {}, 'undo')),
          ),
        undo: (actor, board, sent) =>
          write(
            actor,
            board,
            { ...sent, says: 'Undo', undoes: [sent.undoes] },
            Effect.fnUntraced(function* ({ held, may }, at) {
              const change = yield* log.read(board, sent.undoes)
              if (change === undefined)
                return yield* refused('deleted', 'There is no such change. board_history has the IDs of all of them')
              if (change.by !== actor.person.id)
                return yield* refused('not_allowed', `${change.byName} made this change. You can undo your own`)
              const later = yield* sinceThen(board, held, change.revision)
              if (later.some((one) => one.undoes.includes(change.id)))
                return yield* refused('changed_since', 'This change is undone already')
              yield* orRefuse(roleFor(change.recorded.edits, may))
              return (file) => {
                const own = guard(file, later, (by) => by.by === actor.person.id),
                  undone = file.accept(change.recorded.undo, settle(at), own, 'undo')
                return 'refusal' in undone && undone.refusal.refused === 'changed_since'
                  ? refuse(
                      'changed_since',
                      'You or somebody else changed this afterwards, so it can no longer be undone',
                    )
                  : undone
              }
            }),
          ),
        restore: Effect.fn('Changes.restore')(function* (actor, board, { revision, changeId, latest }) {
          yield* boards.access(actor, board, 'commenter')
          // It can take a while, and what was once saved stays the same.
          const old = yield* Effect.result(boards.at(board, revision)),
            said = { changeId, connection: 'restore', says: `Restore version ${revision}` }
          return yield* write(
            actor,
            board,
            said,
            Effect.fnUntraced(function* ({ held, may }, at) {
              if (!atLeast(may, 'editor'))
                return yield* refused('not_allowed', 'Only editors can restore an earlier version')
              if (latest !== undefined && latest !== held.revision)
                return yield* refused('changed_since', 'The board has changed in the meantime. Look at it again first')
              const { reader } = yield* Effect.fromResult(old)
              return (file) => {
                const step = boardSwap(file.reader, reader)
                return step === undefined
                  ? refuse('invalid', 'The board is at this version already')
                  : file.accept([step], settle(at), {}, 'undo')
              }
            }),
          )
        }),
        sentBefore: Effect.fnUntraced(function* (actor, board, { changeId, says, asked }) {
          yield* boards.access(actor, board, 'commenter')
          return yield* earlier(actor, board, { changeId, says, asked: digest(asked) })
        }),
        after: log.after,
        history: log.history,
      })
    }),
  )
}
