import { type Principal, roleFrom, type Share } from '@agent-access/client'
import { AccessRefused } from '@agent-access/client/effect'
import { Database, type DatabaseError } from '@agent-kit/database/effect'
import {
  atLeast,
  type BoardReader,
  board as boardType,
  copyBoard,
  type LiveEvent,
  OpenArtifact,
  type Refusal,
  type Role,
  refuse,
} from '@agent-whiteboard/engine'
import { Cause, Context, Effect, Layer } from 'effect'
import { type Fails, isRefused, orRefuse, refused } from '../data/refusals.ts'
import type { OneOfThem } from '../rules/members.ts'
import { type Actor, mayOnlyRead } from '../rules/people.ts'
import { mostWeight, tooHeavy, weightOf } from '../rules/weight.ts'
import { Crowd } from './crowd.ts'
import { NewId } from './ids.ts'
import { type File, type Held, notThere, OpenBoards } from './open-boards.ts'
import { Snapshots } from './snapshots.ts'
import { now } from './time.ts'
import { Turns } from './turns.ts'

/** Where a new board belongs: in an organization, or where another board of this person is. */
export interface Place {
  readonly organization?: string | undefined
  readonly beside?: string | undefined
}
export interface About {
  readonly title: string
  readonly organization: string | null
  readonly revision: number
  readonly shares: readonly Share[]
}
/**
 * While somebody changes a board or what belongs to it. Nobody else changes any of that until it is saved. It is one
 * transaction: all that the work writes is saved, or nothing if it fails.
 */
export interface Turn {
  readonly actor: Actor
  readonly board: string
  readonly may: Role
  readonly about: About
  /** What to do once all is saved. It must not wait for anything. */
  readonly after: (then: () => Effect.Effect<void> | void) => Effect.Effect<void>
}
/** With the board in memory, which stays as it is until all is saved. */
export interface OpenTurn extends Turn {
  readonly held: Held
}
/** What happened to a board. Who has it open is told what that means for them. */
export type Happened =
  | Extract<LiveEvent, { kind: 'changed' | 'closed' }>
  | { readonly kind: 'renamed'; readonly title: string }
  | { readonly kind: 'shared'; readonly shares: readonly Share[] }
type Listener = (board: string, happened: Happened) => void
export interface Seen {
  readonly reader: BoardReader
  readonly revision: number
  readonly snapshot: () => Uint8Array
}
export interface Listed {
  readonly id: string
  readonly title: string
  readonly created: string
  readonly updated: string
  readonly revision: number
  readonly role: Role
  readonly starred: boolean
  readonly folder: string | null
}
export interface Trashed {
  readonly id: string
  readonly title: string
  readonly deleted: string
}
/** Looks at the shares as they are when they are changed, and refuses what may not be done any more. */
type Check = (shares: Share[]) => Effect.Effect<void, Fails>

/** What a board may weigh. A test brings a small one. */
export const MostWeight = Context.Reference<number>('whiteboard/MostWeight', { defaultValue: () => mostWeight })

/** The boards, who may do what with each, and the one place where something about one of them changes. */
export class Boards extends Context.Service<
  Boards,
  {
    readonly listen: (listener: Listener) => void
    readonly tell: (board: string, happened: Happened) => void
    /** Runs while nobody changes the board or anything that belongs to it. Nothing here may be called in it that does. */
    readonly turn: <A, E, R>(board: string, work: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
    /** Something about a board that is not on it. Refuses whoever may not do that. */
    readonly alone: <A, E, R>(
      actor: Actor,
      board: string,
      needs: Role,
      work: (turn: Turn) => Effect.Effect<A, E, R>,
    ) => Effect.Effect<A, E | Fails, R>
    /** The same, for what changes the board itself or depends on what is there. */
    readonly open: <A, E, R>(
      actor: Actor,
      board: string,
      needs: Role,
      work: (turn: OpenTurn) => Effect.Effect<A, E, R>,
    ) => Effect.Effect<A, E | Fails, R>
    /** In a turn that saves a change: the board is at this revision now. */
    readonly advance: (board: string, revision: number, at: string) => Effect.Effect<void, DatabaseError>

    /** What the actor may do here, or why they may not. */
    readonly access: (actor: Actor, board: string, needs?: Role) => Effect.Effect<Role, Fails>
    /** The same, for whoever knows about the board already. */
    readonly roleIn: (
      about: Pick<About, 'shares'> | undefined,
      actor: Actor,
      board: string,
      needs?: Role,
    ) => Role | Refusal
    /** Nothing if the board is not there or in the trash. */
    readonly about: (board: string) => Effect.Effect<About | undefined, DatabaseError>
    readonly list: (actor: Actor) => Effect.Effect<readonly Listed[], DatabaseError>
    readonly create: (
      actor: Actor,
      title: string,
      place?: Place & { readonly snapshot?: Uint8Array },
    ) => Effect.Effect<string, Fails>
    /** A new board of this person, beside the board as it is or as it was at an earlier revision. */
    readonly duplicate: (actor: Actor, board: string, title: string, revision?: number) => Effect.Effect<string, Fails>
    readonly rename: (actor: Actor, board: string, title: string) => Effect.Effect<void, Fails>
    readonly delete: (actor: Actor, board: string) => Effect.Effect<void, Fails>
    readonly deleted: (actor: Actor) => Effect.Effect<readonly Trashed[], DatabaseError>
    readonly bringBack: (actor: Actor, board: string) => Effect.Effect<void, Fails>
    /** Only out of the trash. All that belongs to the board goes with it. */
    readonly deleteForever: (actor: Actor, board: string) => Effect.Effect<void, Fails>

    /** Who can open it, as far as is known. Callers have waited for `crowd.load`, and checked access. */
    readonly members: (board: string) => Effect.Effect<readonly OneOfThem[], DatabaseError>
    /** Callers have checked that an owner asks. That was a moment ago, so `check` looks at the shares again. */
    readonly share: (board: string, share: Share, check: Check) => Effect.Effect<void, Fails>
    readonly unshare: (board: string, principal: Principal, check: Check) => Effect.Effect<void, Fails>

    /** A copy of the board as it was after that change. Callers have checked access. */
    readonly at: (board: string, revision: number) => Effect.Effect<File, Fails>
    /** Callers have checked access. */
    readonly read: (board: string) => Effect.Effect<Seen, Fails>
    /** The board as it is, or as it was at an earlier revision. Callers have checked access. */
    readonly version: (board: string, revision?: number) => Effect.Effect<Seen, Fails>
    /** Ends when everything that was asked for is saved. */
    readonly settled: Effect.Effect<void>
  }
>()('whiteboard/Boards') {
  static readonly layer = Layer.effect(
    Boards,
    Effect.gen(function* () {
      const db = yield* Database,
        snapshots = yield* Snapshots,
        crowd = yield* Crowd,
        open = yield* OpenBoards,
        turns = yield* Turns,
        newId = yield* NewId,
        most = yield* MostWeight,
        listeners = new Set<Listener>()

      const tell = (board: string, happened: Happened): void => {
        for (const listener of listeners) listener(board, happened)
      }
      const after: Turn['after'] = (then) => db.afterCommit(Effect.suspend(() => then() ?? Effect.void))

      const roleIn: Boards['Service']['roleIn'] = (about, actor, board, needs = 'viewer') => {
        const has = about === undefined ? null : roleFrom(about.shares, actor.identity, { sharePublicly: false })
        if (has === null) return refuse('not_there', 'There is no such board, or you have no access to it')
        crowd.meet(board, actor.identity)
        if (!atLeast(has, needs)) return refuse('not_allowed', `You are ${has} of this board, and this needs ${needs}`)
        if (needs !== 'viewer' && !actor.mayEdit) return refuse('not_allowed', mayOnlyRead)
        return has
      }
      const about = Effect.fnUntraced(function* (board: string) {
        const rows = yield* db.all<Omit<About, 'shares'> & Share>(
          `SELECT b.title, b.organization, b.revision, s.principal, s.role FROM boards b JOIN shares s ON s.board = b.id
           WHERE b.id = $1 AND b.deleted IS NULL ORDER BY s.principal`,
          [board],
        )
        const [first] = rows
        if (first === undefined) return undefined
        const { title, organization, revision } = first
        return { title, organization, revision, shares: rows.map(({ principal, role }) => ({ principal, role })) }
      })
      const access = Effect.fn('Boards.access')(function* (actor: Actor, board: string, needs: Role = 'viewer') {
        return yield* orRefuse(roleIn(yield* about(board), actor, board, needs))
      })
      const asked = <A, E, R>(actor: Actor, board: string, needs: Role, work: (turn: Turn) => Effect.Effect<A, E, R>) =>
        turns.save(
          board,
          Effect.gen(function* () {
            const there = yield* about(board),
              may = yield* orRefuse(roleIn(there, actor, board, needs))
            return there === undefined ? yield* notThere : yield* work({ actor, board, may, about: there, after })
          }),
        )
      const alone: Boards['Service']['alone'] = (actor, board, needs, work) =>
        turns.take(board, asked(actor, board, needs, work))

      /** Where a new board of this actor belongs: what they asked for, or their only organization, or nowhere but to them. */
      const home = Effect.fnUntraced(function* ({ identity }: Actor, { organization: wanted, beside }: Place) {
        const { organizations } = identity,
          [first] = organizations
        if (beside !== undefined) {
          const there = (yield* about(beside))?.organization
          return organizations.some(({ id }) => id === there) ? (there ?? null) : (first?.id ?? null)
        }
        if (wanted === undefined && organizations.length > 1)
          return yield* refused(
            'invalid',
            `Say for which organization: ${organizations.map(({ id, name }) => `${id} (${name})`).join(', ')}`,
          )
        if (wanted === undefined) return first?.id ?? null
        return organizations.some(({ id }) => id === wanted)
          ? wanted
          : yield* refused('not_allowed', 'You are not in that organization')
      })
      const create: Boards['Service']['create'] = Effect.fn('Boards.create')(function* (
        actor,
        title,
        { snapshot = boardType.empty(title), ...place } = {},
      ) {
        if (!actor.mayEdit) return yield* refused('not_allowed', mayOnlyRead)
        const organization = yield* home(actor, place)
        if (
          snapshot.length > most ||
          Buffer.from(snapshot.buffer, snapshot.byteOffset, snapshot.length).includes('"formula":')
        )
          yield* orRefuse(tooHeavy(weightOf(new OpenArtifact(boardType, snapshot).reader), most))
        const id = newId('a_'),
          at = yield* now,
          contents = yield* snapshots.upload(snapshot)
        // As part of the organization, so that a board stays with it when this person leaves.
        const owner: Principal =
          organization === null ? `person:${actor.person.id}` : `member:${organization}:${actor.person.id}`
        yield* db.transaction(
          Effect.gen(function* () {
            yield* db.run(
              'INSERT INTO boards (id, organization, title, revision, created, updated) VALUES ($1, $2, $3, 0, $4, $4)',
              [id, organization, title, at],
            )
            yield* contents.save(id, 0)
            yield* db.run("INSERT INTO shares (board, principal, role) VALUES ($1, $2, 'owner')", [id, owner])
          }),
        )
        return id
      })

      const read = (board: string) =>
        Effect.map(
          open.get(board),
          ({ file, revision }): Seen => ({ reader: file.reader, revision, snapshot: () => file.save() }),
        )
      const version = (board: string, revision?: number) =>
        revision === undefined
          ? read(board)
          : Effect.map(
              open.at(board, revision),
              (old): Seen => ({ reader: old.reader, revision, snapshot: () => old.save() }),
            )

      const deleted = (actor: Actor) =>
        db.all<Trashed>(
          `SELECT DISTINCT b.id, b.title, b.deleted FROM boards b JOIN shares s ON s.board = b.id
           WHERE s.principal = ANY($1) AND s.role = 'owner' AND b.deleted IS NOT NULL ORDER BY b.deleted DESC, b.id`,
          [[...actor.identity.principals]],
        )
      /** In the trash the owner decides, whatever else they may do now. */
      const trashed = (actor: Actor, board: string, work: Effect.Effect<unknown, DatabaseError>) =>
        turns.take(
          board,
          turns.save(
            board,
            Effect.gen(function* () {
              if (!(yield* deleted(actor)).some(({ id }) => id === board)) return yield* notThere
              yield* work
            }),
          ),
        )
      const changeShares = (board: string, check: Check, change: Effect.Effect<unknown, DatabaseError>) =>
        turns.take(
          board,
          turns.save(
            board,
            Effect.gen(function* () {
              yield* check([...(yield* crowd.shares(board))])
              yield* change
              const shares = yield* crowd.shares(board)
              if (!shares.some(({ role }) => role === 'owner'))
                return yield* new AccessRefused({
                  code: 'conflict',
                  message: 'Somebody has to own it. Make another person owner first.',
                })
              yield* after(() => tell(board, { kind: 'shared', shares }))
            }),
          ),
        )

      return Boards.of({
        listen: (listener) => void listeners.add(listener),
        tell,
        turn: turns.take,
        alone,
        open: (actor, board, needs, work) =>
          turns.take(
            board,
            Effect.gen(function* () {
              // Before anything is read from the disk for them.
              if (!open.has(board)) yield* access(actor, board, needs)
              const held = yield* open.load(board)
              return yield* asked(actor, board, needs, (turn) =>
                Effect.andThen(
                  open.catchUp(board, held, turn.about.revision),
                  Effect.suspend(() => work({ ...turn, held })),
                ),
              ).pipe(
                // Whether it was saved is not always known. The next one reads the board again.
                Effect.tapCause((cause) =>
                  Effect.sync(() => {
                    if (!onlyRefused(cause)) open.drop(board)
                  }),
                ),
              )
            }),
          ),
        advance: (board, revision, at) =>
          Effect.asVoid(db.run('UPDATE boards SET revision = $1, updated = $2 WHERE id = $3', [revision, at, board])),
        access,
        roleIn,
        about,
        list: Effect.fn('Boards.list')(function* (actor) {
          const all = yield* db.all<Listed>(
            `SELECT b.id, b.title, b.created, b.updated, b.revision, s.role, coalesce(f.starred, false) AS starred,
               f.folder
             FROM boards b JOIN shares s ON s.board = b.id LEFT JOIN filed f ON f.board = b.id AND f.person = $1
             WHERE s.principal = ANY($2) AND b.deleted IS NULL ORDER BY b.updated DESC, b.id, s.principal`,
            [actor.person.id, [...actor.identity.principals]],
          )
          // Somebody can have a board in more than one way. The best one counts.
          const mine = new Map<string, Listed>()
          for (const board of all) {
            const { role } = mine.get(board.id) ?? board
            mine.set(board.id, atLeast(role, board.role) ? { ...board, role } : board)
          }
          return [...mine.values()]
        }),
        create,
        duplicate: Effect.fn('Boards.duplicate')(function* (actor, board, title, revision) {
          yield* access(actor, board)
          const seen = yield* version(board, revision),
            copy = yield* orRefuse(copyBoard(seen.snapshot(), title, () => newId('')))
          return yield* create(actor, title, { beside: board, snapshot: copy })
        }),
        rename: (actor, board, title) =>
          alone(actor, board, 'editor', () =>
            Effect.andThen(
              db.run('UPDATE boards SET title = $1 WHERE id = $2', [title, board]),
              after(() => tell(board, { kind: 'renamed', title })),
            ),
          ),
        delete: (actor, board) =>
          alone(actor, board, 'owner', () =>
            Effect.gen(function* () {
              yield* db.run('UPDATE boards SET deleted = $1 WHERE id = $2', [yield* now, board])
              yield* after(() => {
                open.drop(board)
                tell(board, { kind: 'closed', why: 'deleted' })
              })
            }),
          ),
        deleted,
        bringBack: (actor, board) =>
          trashed(actor, board, db.run('UPDATE boards SET deleted = NULL WHERE id = $1', [board])),
        deleteForever: (actor, board) =>
          trashed(
            actor,
            board,
            Effect.gen(function* () {
              yield* db.run('DELETE FROM boards WHERE id = $1', [board])
              yield* snapshots.remove(board)
              open.drop(board)
            }),
          ),
        members: (board) => Effect.map(crowd.shares(board), (shares) => crowd.known(board, shares)),
        share: (board, { principal, role }, check) =>
          changeShares(
            board,
            check,
            db.run(
              `INSERT INTO shares (board, principal, role) VALUES ($1, $2, $3)
               ON CONFLICT (board, principal) DO UPDATE SET role = excluded.role`,
              [board, principal, role],
            ),
          ),
        unshare: (board, principal, check) =>
          changeShares(
            board,
            check,
            db.run('DELETE FROM shares WHERE board = $1 AND principal = $2', [board, principal]),
          ),
        at: open.at,
        read,
        version,
        settled: open.settled,
      })
    }),
  )
}
/** Nothing was saved then, and the board in memory is as it was. */
const onlyRefused = (cause: Cause.Cause<unknown>): boolean =>
  cause.reasons.every((reason) => Cause.isFailReason(reason) && isRefused(reason.error))
