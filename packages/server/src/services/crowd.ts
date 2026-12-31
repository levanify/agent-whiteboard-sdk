import type { Identity, Principal, Share } from '@agent-access/client'
import { type AccessFailure, People } from '@agent-access/client/effect'
import { Database, type DatabaseError } from '@agent-kit/database/effect'
import type { Member } from '@agent-whiteboard/engine'
import { Context, Effect, Layer } from 'effect'
import { everybody, type OneOfThem, Writer, writerIn } from '../rules/members.ts'
import { saved } from '../rules/saved.ts'
import { clock } from './time.ts'

/** As long as an identity is remembered, so that everything about one person changes within a minute. */
const fresh = 60_000
/** Whoever has a board open is met again every few seconds. */
const near = 30_000

/**
 * The people behind the shares of a board: whom one can mention, whose name a note has, whose private notes count.
 * What somebody may do is never decided here, but in `boards.ts`, with what lets them in themselves.
 *
 * A change of a board cannot wait for an answer from elsewhere. So `load` asks first, and `known` tells what is known.
 */
export class Crowd extends Context.Service<
  Crowd,
  {
    readonly shares: (board: string) => Effect.Effect<readonly Share[], DatabaseError>
    /** An agent has less than its person, so it says nothing about them. */
    readonly meet: (board: string, identity: Identity) => void
    /** Asks for those whom we do not know, or not any more. Goes on with what it has if there is no answer. */
    readonly load: (board: string) => Effect.Effect<void, AccessFailure | DatabaseError>
    /** Whether somebody wrote private notes who is not among these, and nobody could say why. */
    readonly isUnsure: (board: string, known: readonly OneOfThem[]) => Effect.Effect<boolean, DatabaseError>
    /** By name. */
    readonly known: (board: string, shares: readonly Share[]) => readonly OneOfThem[]
  }
>()('whiteboard/Crowd') {
  static readonly layer = Layer.effect(
    Crowd,
    Effect.gen(function* () {
      const db = yield* Database,
        people = yield* People,
        time = yield* clock,
        // Shared by all boards: many are open to the same organization.
        behind = new Map<Principal, { readonly people: readonly Member[]; readonly at: number }>(),
        // Who was at a board or asked for just now. They may be missing above, in an organization of thousands.
        // Null for somebody who is gone, which is not the same as somebody who could not be asked for.
        met = new Map<string, Map<string, { readonly writer: Writer | null; readonly at: number }>>()

      const shares = (board: string) =>
        db.all<Share>('SELECT principal, role FROM shares WHERE board = $1 ORDER BY principal', [board])
      const remember = (board: string, person: string, writer: Writer | null): void => {
        const there = met.get(board) ?? new Map()
        there.set(person, { writer, at: time() })
        met.set(board, there)
      }
      const writers = (board: string) =>
        Effect.map(db.all<{ person: string }>('SELECT DISTINCT person FROM drafts WHERE board = $1', [board]), (rows) =>
          rows.map(({ person }) => person),
        )
      const known = (board: string, given: readonly Share[]): readonly OneOfThem[] => {
        const there = met.get(board),
          now = time()
        for (const [id, { at }] of there ?? []) if (now - at > near) there?.delete(id)
        if (there?.size === 0) met.delete(board)
        return everybody(
          given,
          (principal) => behind.get(principal)?.people ?? [],
          Array.from(there ?? [], ([id, { writer }]) => ({ id, writer })),
        )
      }
      /** An app that brings its own people may know nobody who is away. Then what let them in when they wrote counts. */
      const ask = Effect.fnUntraced(function* (board: string, person: string) {
        const identity = yield* people.identity(person)
        if (identity !== null) return writerIn(identity)
        if (people.kind !== 'host') return null
        const row = yield* db.one<{ writer: string }>(
          `SELECT writer FROM drafts WHERE board = $1 AND person = $2 AND writer IS NOT NULL
           ORDER BY number DESC LIMIT 1`,
          [board, person],
        )
        return row === undefined ? null : saved(Writer, row.writer)
      })
      const askForAll = Effect.fnUntraced(function* (board: string, given: readonly Share[], now: number) {
        const old = given.map(({ principal }) => principal).filter((one) => now - (behind.get(one)?.at ?? 0) >= fresh)
        for (let at = 0; at < old.length; at += 200)
          for (const { principal, people: found } of yield* people.call('members', {
            principals: old.slice(at, at + 200),
          }))
            behind.set(principal, { at: now, people: found.map(({ id, name }) => ({ id, name })) })
        const there = new Set(known(board, given).map(({ id }) => id)),
          missing = (yield* writers(board)).filter((id) => !there.has(id))
        yield* Effect.forEach(missing, (id) => Effect.map(ask(board, id), (writer) => remember(board, id, writer)), {
          concurrency: 8,
          discard: true,
        })
      })
      return Crowd.of({
        shares,
        meet: (board, identity) => {
          if (!('agent' in identity)) remember(board, identity.person.id, writerIn(identity))
        },
        load: Effect.fn('Crowd.load')(function* (board) {
          const now = time()
          yield* Effect.catchTag(askForAll(board, yield* shares(board), now), 'AccessUnreachable', () => Effect.void)
        }),
        isUnsure: Effect.fnUntraced(function* (board, all) {
          const there = new Set([...all.map(({ id }) => id), ...(met.get(board)?.keys() ?? [])])
          return (yield* writers(board)).some((id) => !there.has(id))
        }),
        known,
      })
    }),
  )
}
