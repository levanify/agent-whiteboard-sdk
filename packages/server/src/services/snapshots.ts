import { promisify } from 'node:util'
import { zstdCompress, zstdDecompress } from 'node:zlib'
import {
  Database,
  type DatabaseError,
  Files,
  type FileTooLarge,
  type StorageUnavailable,
} from '@agent-kit/database/effect'
import { Cause, Context, Effect, Layer } from 'effect'
import { cut } from '../rules/parts.ts'

const compress = promisify(zstdCompress),
  decompress = promisify(zstdDecompress)
/** We packed it ourselves, so what cannot be packed or unpacked is a bug. */
const packing = (work: () => Promise<Buffer>) =>
  Effect.orDie(Effect.tryPromise({ try: work, catch: (error) => new Cause.UnknownError(error) }))

export interface Snapshot {
  /** The revision that the board is at. */
  readonly latest: number
  readonly revision: number
  readonly bytes: Uint8Array
}
/** The contents of each board as of one revision. The board can be further by now, so later changes are played after it. */
export class Snapshots extends Context.Service<
  Snapshots,
  {
    /** Stores the bytes. They belong to no board until they are saved, in a transaction. */
    readonly upload: (bytes: Uint8Array) => Effect.Effect<
      {
        /** Takes the place of the one before. */
        readonly save: (board: string, revision: number) => Effect.Effect<void, DatabaseError>
      },
      DatabaseError | StorageUnavailable | FileTooLarge
    >
    /** After the board itself, so that none is saved for it any more. */
    readonly remove: (board: string) => Effect.Effect<void, DatabaseError>
    /** The newest one, or nothing if there is no such board. */
    readonly read: (board: string) => Effect.Effect<Snapshot | undefined, DatabaseError | StorageUnavailable>
  }
>()('whiteboard/Snapshots') {
  static readonly layer = Layer.effect(
    Snapshots,
    Effect.gen(function* () {
      const db = yield* Database,
        files = yield* Files
      return Snapshots.of({
        upload: Effect.fn('Snapshots.upload')(function* (bytes) {
          const packed = yield* packing(() => compress(bytes)),
            parts = yield* Effect.forEach(cut(packed), (part) => files.upload(part), { concurrency: 1 })
          const save = Effect.fnUntraced(function* (board: string, revision: number) {
            for (const [at, part] of parts.entries()) yield* part.save(`${board}/${revision}/${at}`)
            const before = yield* db.one<{ revision: number }>(
              'SELECT revision FROM snapshots WHERE board = $1 FOR UPDATE',
              [board],
            )
            if (before !== undefined && before.revision >= revision)
              return yield* Effect.die(new Error(`Board ${board} has a newer snapshot`))
            yield* db.run(
              `INSERT INTO snapshots (board, revision, parts) VALUES ($1, $2, $3)
               ON CONFLICT (board) DO UPDATE SET revision = excluded.revision, parts = excluded.parts`,
              [board, revision, parts.length],
            )
            if (before !== undefined) yield* files.remove(`${board}/${before.revision}`)
          })
          return { save }
        }),
        remove: files.remove,
        read: Effect.fn('Snapshots.read')(function* (board) {
          for (let tries = 0; tries < 10; tries++) {
            const at = yield* db.one<{ latest: number; revision: number; parts: number }>(
              `SELECT b.revision AS latest, s.revision, s.parts
               FROM boards b JOIN snapshots s ON s.board = b.id WHERE b.id = $1`,
              [board],
            )
            if (at === undefined) return undefined
            const parts: Uint8Array[] = []
            for (let part = 0; part < at.parts; part++) {
              const bytes = yield* files.read(`${board}/${at.revision}/${part}`)
              if (bytes !== undefined) parts.push(bytes)
            }
            // Otherwise a newer one took its place while this one was read.
            if (parts.length === at.parts) {
              const bytes = yield* packing(() => decompress(Buffer.concat(parts)))
              return { latest: at.latest, revision: at.revision, bytes: new Uint8Array(bytes) }
            }
          }
          return yield* Effect.die(new Error(`Board ${board} has no complete snapshot`))
        }),
      })
    }),
  )
}
