import { promisify } from 'node:util'
import { zstdCompress, zstdDecompress } from 'node:zlib'
import type { Files, Sql } from '@agent-kit/database'

const compress = promisify(zstdCompress),
  decompress = promisify(zstdDecompress)
/** The database that is built in needs a hundred times the memory of one value, and a board can have 200 MB. */
const partSize = 2_000_000
export const cut = (bytes: Uint8Array): readonly Uint8Array[] =>
  Array.from({ length: Math.ceil(bytes.length / partSize) }, (_, at) =>
    bytes.subarray(at * partSize, (at + 1) * partSize),
  )

/** The contents of each board as of one revision. The board can be further by now, so later changes are played after it. */
export class Snapshots {
  readonly #sql: Sql
  readonly #files: Files
  constructor(sql: Sql, files: Files) {
    this.#sql = sql
    this.#files = files
  }
  /** Stores the bytes. They belong to no board until they are saved, in a transaction. */
  async upload(bytes: Uint8Array) {
    const parts: Awaited<ReturnType<Files['upload']>>[] = []
    for (const part of cut(await compress(bytes))) parts.push(await this.#files.upload(part))
    /** Takes the place of the one before. */
    const save = async (sql: Sql, board: string, revision: number): Promise<void> => {
      for (const [at, part] of parts.entries()) await part.save(sql, `${board}/${revision}/${at}`)
      const before = await sql.one<{ revision: number }>('SELECT revision FROM snapshots WHERE board = $1 FOR UPDATE', [
        board,
      ])
      if (before !== undefined && before.revision >= revision) throw new Error(`Board ${board} has a newer snapshot`)
      await sql.run(
        `INSERT INTO snapshots (board, revision, parts) VALUES ($1, $2, $3)
         ON CONFLICT (board) DO UPDATE SET revision = excluded.revision, parts = excluded.parts`,
        [board, revision, parts.length],
      )
      if (before !== undefined) await this.#files.remove(sql, `${board}/${before.revision}`)
    }
    return { save }
  }
  /** After the board itself, so that none is saved for it any more. */
  async remove(sql: Sql, board: string): Promise<void> {
    await this.#files.remove(sql, board)
  }
  /** The newest one, and the revision that the board is at. */
  async read(board: string) {
    for (let tries = 0; tries < 10; tries++) {
      const at = await this.#sql.one<{ latest: number; revision: number; parts: number }>(
        'SELECT b.revision AS latest, s.revision, s.parts FROM boards b JOIN snapshots s ON s.board = b.id WHERE b.id = $1',
        [board],
      )
      if (at === undefined) return undefined
      const parts: Uint8Array[] = []
      for (let part = 0; part < at.parts; part++) {
        const bytes = await this.#files.read(this.#sql, `${board}/${at.revision}/${part}`)
        if (bytes !== undefined) parts.push(bytes)
      }
      // Otherwise a newer one took its place while this one was read.
      if (parts.length === at.parts)
        return {
          latest: at.latest,
          revision: at.revision,
          bytes: new Uint8Array(await decompress(Buffer.concat(parts))),
        }
    }
    throw new Error(`Board ${board} has no complete snapshot`)
  }
}
