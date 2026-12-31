import { DatabaseSync, type SQLInputValue, type SQLOutputValue } from 'node:sqlite'

/** Databases from before version 0.3 had accounts of their own, and nobody in them is anybody here. */
export const first = 7
/** Each step runs once, in order. Add a step at the end; never change one that has been released. */
export const steps = [
  // People are known elsewhere. Here they are only ids. A board without an organization belongs to one person alone.
  `CREATE TABLE boards (id TEXT PRIMARY KEY, organization TEXT, title TEXT NOT NULL, revision INTEGER NOT NULL, snapshot BLOB NOT NULL, snapshot_at INTEGER NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL, deleted TEXT) STRICT;
   CREATE TABLE shares (board TEXT NOT NULL REFERENCES boards ON DELETE CASCADE, principal TEXT NOT NULL, role TEXT NOT NULL, PRIMARY KEY (board, principal)) STRICT;
   CREATE INDEX shares_principal ON shares (principal);
   CREATE TABLE changes (board TEXT NOT NULL REFERENCES boards ON DELETE CASCADE, revision INTEGER NOT NULL, id TEXT NOT NULL UNIQUE, change_id TEXT NOT NULL, by TEXT NOT NULL, content TEXT NOT NULL, PRIMARY KEY (board, revision), UNIQUE (board, by, change_id)) STRICT;
   CREATE TABLE timers (board TEXT PRIMARY KEY REFERENCES boards ON DELETE CASCADE, by_name TEXT NOT NULL, length INTEGER NOT NULL, ends INTEGER, remains INTEGER NOT NULL) STRICT;
   CREATE TABLE votes (id TEXT PRIMARY KEY, board TEXT NOT NULL UNIQUE REFERENCES boards ON DELETE CASCADE, by_name TEXT NOT NULL, frames TEXT NOT NULL, votes_each INTEGER NOT NULL, closed INTEGER NOT NULL) STRICT;
   CREATE TABLE ballots (vote TEXT NOT NULL REFERENCES votes ON DELETE CASCADE, person TEXT NOT NULL, votes TEXT NOT NULL, PRIMARY KEY (vote, person)) STRICT;
   CREATE TABLE templates (id TEXT PRIMARY KEY, person TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, created TEXT NOT NULL) STRICT;
   CREATE INDEX templates_person ON templates (person);
   CREATE TABLE rounds (board TEXT PRIMARY KEY REFERENCES boards ON DELETE CASCADE, id TEXT NOT NULL, by_name TEXT NOT NULL) STRICT;
   CREATE TABLE drafts (id TEXT PRIMARY KEY, board TEXT NOT NULL REFERENCES rounds ON DELETE CASCADE, person TEXT NOT NULL, by_name TEXT NOT NULL, words TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL) STRICT;
   CREATE INDEX drafts_board ON drafts (board);`,
  // Folders, stars and what somebody has seen belong to one person. They say nothing about who may open a board.
  `CREATE TABLE folders (id TEXT PRIMARY KEY, person TEXT NOT NULL, name TEXT NOT NULL) STRICT;
   CREATE INDEX folders_person ON folders (person);
   CREATE TABLE filed (person TEXT NOT NULL, board TEXT NOT NULL REFERENCES boards ON DELETE CASCADE, starred INTEGER NOT NULL, folder TEXT REFERENCES folders ON DELETE SET NULL, PRIMARY KEY (person, board)) STRICT;
   CREATE TABLE seen_comments (person TEXT NOT NULL, board TEXT NOT NULL REFERENCES boards ON DELETE CASCADE, ids TEXT NOT NULL, PRIMARY KEY (person, board)) STRICT;
   CREATE TABLE versions (board TEXT NOT NULL REFERENCES boards ON DELETE CASCADE, revision INTEGER NOT NULL, name TEXT NOT NULL, by_name TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (board, revision)) STRICT;
   CREATE TABLE previews (board TEXT PRIMARY KEY REFERENCES boards ON DELETE CASCADE, revision INTEGER NOT NULL, preview TEXT NOT NULL, words TEXT NOT NULL, searched TEXT NOT NULL) STRICT;`,
  `CREATE TABLE board_outcomes (board TEXT NOT NULL REFERENCES boards ON DELETE CASCADE,
    revision INTEGER NOT NULL,connection TEXT,trace TEXT,via TEXT NOT NULL,at TEXT NOT NULL,
    PRIMARY KEY(board,revision)) STRICT;`,
  // A round that is over stays as long as it has notes that were not revealed. `writer` is what let them in, as JSON.
  `ALTER TABLE rounds ADD COLUMN is_over INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE drafts ADD COLUMN writer TEXT;`,
]

type Row = Record<string, SQLOutputValue>
export interface Store {
  readonly all: (sql: string, ...values: readonly SQLInputValue[]) => readonly Row[]
  /** One row at a time, for rows that are too large to hold all of them. */
  readonly each: (sql: string, ...values: readonly SQLInputValue[]) => Iterable<Row>
  readonly one: (sql: string, ...values: readonly SQLInputValue[]) => Row | undefined
  /** Gives the number of rows that changed. */
  readonly run: (sql: string, ...values: readonly SQLInputValue[]) => number
  /** Everything in it happens, or nothing. */
  readonly together: <T>(work: () => T) => T
  readonly close: () => void
}

export function openStore(path: string): Store {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON')
  const together = <T>(work: () => T): T => {
    if (db.isTransaction) return work()
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      db.exec('COMMIT')
      return result
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK')
      throw error
    }
  }
  together(() => {
    const at = Number(db.prepare('PRAGMA user_version').get()?.['user_version'] ?? 0)
    if (at > 0 && at < first)
      throw new Error('This database is from before version 0.3, which knows people in another way. Use a new file')
    const done = at === 0 ? 0 : at - first + 1
    if (done > steps.length) throw new Error('This database was written by a newer version of Agent Whiteboard')
    for (const step of steps.slice(done)) db.exec(step)
    db.exec(`PRAGMA user_version = ${first + steps.length - 1}`)
  })
  return {
    all: (sql, ...values) => db.prepare(sql).all(...values),
    each: (sql, ...values) => db.prepare(sql).iterate(...values),
    one: (sql, ...values) => db.prepare(sql).get(...values),
    run: (sql, ...values) => Number(db.prepare(sql).run(...values).changes),
    together,
    close: () => db.close(),
  }
}
