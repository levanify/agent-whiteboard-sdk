import { Database, type DatabaseError } from '@agent-kit/database/effect'
import type { Change } from '@agent-whiteboard/engine'
import { Context, Effect, Layer, Schema } from 'effect'
import {
  backward,
  changeIn,
  forward,
  type HistoryPart,
  inParts,
  type Past,
  past,
  type Said,
  said,
  type Whole,
} from '../rules/changes.ts'
import { saved, savedInEach } from '../rules/saved.ts'

const whole = 'c.about, c.forward, c.backward'
/** So many changes are read at once, and fewer if they are large. One can have 40 MB of pictures. */
const atOnce = { rows: 200, bytes: 8_000_000 }
const pasts = Schema.Array(past),
  saids = Schema.Array(said)
const asking = Schema.Struct({ asked: Schema.optional(Schema.String) })

/** What plays one change again, or what takes it back. `at` is the revision that this leads to. */
export type Step =
  | { readonly at: number; readonly forward: typeof forward.Type }
  | { readonly at: number; readonly backward: typeof backward.Type }
/** Beside a change: which connection made it, and how this server and Agent Kit call that call. */
export interface Origin {
  readonly connection: string | null
  readonly trace: string | null
  /** What an agent asked for. Changes of the page and older ones are saved without it. */
  readonly asked: string | undefined
}

/** Every change of every board, as it was saved. Who may read them, and what a change may be, is decided elsewhere. */
export class ChangeLog extends Context.Service<
  ChangeLog,
  {
    /** In the transaction that makes it the newest one of its board. */
    readonly add: (board: string, change: Change, origin: Origin) => Effect.Effect<void, DatabaseError>
    /** The first one after that revision. */
    readonly after: (board: string, revision: number) => Effect.Effect<Change | undefined, DatabaseError>
    readonly read: (board: string, id: string) => Effect.Effect<Change | undefined, DatabaseError>
    /** The change that a person made with this ID of theirs, with the agent that asked for it and what it asked for. */
    readonly sentAs: (
      board: string,
      person: string,
      changeId: string,
    ) => Effect.Effect<
      { readonly change: Change; readonly agent: string | null; readonly asked: string | undefined } | undefined,
      DatabaseError
    >
    readonly since: (board: string, revision: number) => Effect.Effect<readonly Past[], DatabaseError>
    /** Newest first, without what each change did. */
    readonly history: (board: string, part?: HistoryPart) => Effect.Effect<readonly Said[], DatabaseError>
    /**
     * Hands on what plays the changes after `from` again, up to `to`, one by one. Where `to` is before `from`, what
     * takes them back.
     */
    readonly play: (
      board: string,
      from: number,
      to: number,
      step: (one: Step) => void,
    ) => Effect.Effect<void, DatabaseError>
  }
>()('whiteboard/ChangeLog') {
  static readonly layer = Layer.effect(
    ChangeLog,
    Effect.gen(function* () {
      const db = yield* Database
      return ChangeLog.of({
        add: Effect.fnUntraced(function* (board, change, { connection, trace, asked }) {
          const { revision, id, changeId, by, via, at } = change,
            saved = inParts({ ...change, asked })
          yield* db.run(
            `INSERT INTO changes (board, revision, id, change_id, by, by_name, via, about, forward, backward)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [board, revision, id, changeId, by, saved.by_name, saved.via, saved.about, saved.forward, saved.backward],
          )
          yield* db.run(
            'INSERT INTO board_outcomes (board, revision, connection, trace, via, at) VALUES ($1, $2, $3, $4, $5, $6)',
            [board, revision, connection, trace, via, at],
          )
        }),
        after: Effect.fnUntraced(function* (board, revision) {
          const row = yield* db.one<Whole>(
            `SELECT ${whole} FROM changes c WHERE board = $1 AND revision > $2 ORDER BY revision LIMIT 1`,
            [board, revision],
          )
          return row && changeIn(row)
        }),
        read: Effect.fnUntraced(function* (board, id) {
          const row = yield* db.one<Whole>(`SELECT ${whole} FROM changes c WHERE board = $1 AND id = $2`, [board, id])
          return row && changeIn(row)
        }),
        sentAs: Effect.fnUntraced(function* (board, person, changeId) {
          const row = yield* db.one<Whole & { connection: string | null }>(
            `SELECT ${whole}, o.connection FROM changes c
             LEFT JOIN board_outcomes o ON o.board = c.board AND o.revision = c.revision
             WHERE c.board = $1 AND c.by = $2 AND c.change_id = $3`,
            [board, person, changeId],
          )
          if (row === undefined) return undefined
          const { asked } = saved(asking, row.about)
          return { change: changeIn(row), agent: row.connection, asked }
        }),
        since: Effect.fnUntraced(function* (board, revision) {
          const rows = yield* db.all<Pick<Whole, 'about'>>(
            'SELECT about FROM changes WHERE board = $1 AND revision > $2 ORDER BY revision',
            [board, revision],
          )
          return savedInEach(
            pasts,
            rows.map(({ about }) => about),
          )
        }),
        history: Effect.fnUntraced(function* (
          board,
          { before = Number.MAX_SAFE_INTEGER, limit = 50, author }: HistoryPart = {},
        ) {
          const rows = yield* db.all<Pick<Whole, 'about'>>(
            `SELECT about FROM changes
             WHERE board = $1 AND revision < $2 AND ($3::text IS NULL OR (by = $3 AND by_name = $4))
             ORDER BY revision DESC LIMIT $5`,
            [board, before, author?.by ?? null, author?.byName ?? null, limit],
          )
          return savedInEach(
            saids,
            rows.map(({ about }) => about),
          )
        }),
        play: Effect.fnUntraced(function* (board, from, to, step) {
          const isForward = to >= from,
            [what, order, next] = isForward
              ? (['forward', 'ASC', 'revision > $2 AND revision <= $3'] as const)
              : (['backward', 'DESC', 'revision <= $2 AND revision > $3'] as const)
          for (let at = from; at !== to; ) {
            const rows = yield* db.all<{ revision: number; step: string }>(
              `SELECT revision, step FROM (
                 SELECT revision, step,
                   sum(octet_length(step)) OVER (ORDER BY revision ${order}) - octet_length(step) AS before
                 FROM (SELECT revision, ${what} AS step FROM changes WHERE board = $1 AND ${next}
                       ORDER BY revision ${order} LIMIT ${atOnce.rows}) AS next
               ) AS part WHERE before < ${atOnce.bytes} ORDER BY revision ${order}`,
              [board, at, to],
            )
            if (rows.length === 0)
              return yield* Effect.die(new Error(`Board ${board} has no changes between revisions ${at} and ${to}`))
            for (const { revision, step: text } of rows) {
              at = isForward ? revision : revision - 1
              step(isForward ? { at, forward: saved(forward, text) } : { at, backward: saved(backward, text) })
            }
          }
        }),
      })
    }),
  )
}
