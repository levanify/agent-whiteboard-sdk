import { DatabaseSync, type SQLInputValue, type SQLOutputValue } from 'node:sqlite'

/** Each step runs once, in order. Add a step at the end; never change one that has been released. */
const steps = [
  `CREATE TABLE people (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password TEXT NOT NULL, created TEXT NOT NULL) STRICT;
   CREATE TABLE sessions (token TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people ON DELETE CASCADE, expires INTEGER NOT NULL) STRICT;
   CREATE TABLE keys (id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, person TEXT NOT NULL REFERENCES people ON DELETE CASCADE, name TEXT NOT NULL, edits INTEGER NOT NULL, created TEXT NOT NULL, used TEXT) STRICT;
   CREATE TABLE boards (id TEXT PRIMARY KEY, title TEXT NOT NULL, revision INTEGER NOT NULL, snapshot BLOB NOT NULL, snapshot_at INTEGER NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL, deleted TEXT) STRICT;
   CREATE TABLE members (board TEXT NOT NULL REFERENCES boards ON DELETE CASCADE, person TEXT NOT NULL REFERENCES people ON DELETE CASCADE, role TEXT NOT NULL, PRIMARY KEY (board, person)) STRICT;
   CREATE INDEX members_person ON members (person);
   CREATE TABLE invites (token TEXT PRIMARY KEY, email TEXT NOT NULL, board TEXT NOT NULL REFERENCES boards ON DELETE CASCADE, role TEXT NOT NULL, expires INTEGER NOT NULL, UNIQUE (email, board)) STRICT;
   CREATE TABLE changes (board TEXT NOT NULL REFERENCES boards ON DELETE CASCADE, revision INTEGER NOT NULL, id TEXT NOT NULL UNIQUE, change_id TEXT NOT NULL, by TEXT NOT NULL, content TEXT NOT NULL, PRIMARY KEY (board, revision), UNIQUE (board, by, change_id)) STRICT;`,
  `CREATE TABLE timers (board TEXT PRIMARY KEY REFERENCES boards ON DELETE CASCADE, by_name TEXT NOT NULL, length INTEGER NOT NULL, ends INTEGER, remains INTEGER NOT NULL) STRICT;
   CREATE TABLE votes (id TEXT PRIMARY KEY, board TEXT NOT NULL UNIQUE REFERENCES boards ON DELETE CASCADE, by_name TEXT NOT NULL, frames TEXT NOT NULL, votes_each INTEGER NOT NULL, closed INTEGER NOT NULL) STRICT;
   CREATE TABLE ballots (vote TEXT NOT NULL REFERENCES votes ON DELETE CASCADE, person TEXT NOT NULL REFERENCES people ON DELETE CASCADE, votes TEXT NOT NULL, PRIMARY KEY (vote, person)) STRICT;`,
  `CREATE TABLE templates (id TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people ON DELETE CASCADE, title TEXT NOT NULL, content TEXT NOT NULL, created TEXT NOT NULL) STRICT;
   CREATE INDEX templates_person ON templates (person);`,
  `CREATE TABLE rounds (board TEXT PRIMARY KEY REFERENCES boards ON DELETE CASCADE, id TEXT NOT NULL, by_name TEXT NOT NULL) STRICT;
   CREATE TABLE drafts (id TEXT PRIMARY KEY, board TEXT NOT NULL REFERENCES rounds ON DELETE CASCADE, person TEXT NOT NULL REFERENCES people ON DELETE CASCADE, by_name TEXT NOT NULL, words TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL) STRICT;
   CREATE INDEX drafts_board ON drafts (board);`,
  // Folders and stars belong to one person. They say nothing about who may open a board.
  `CREATE TABLE folders (id TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people ON DELETE CASCADE, name TEXT NOT NULL) STRICT;
   CREATE INDEX folders_person ON folders (person);
   CREATE TABLE filed (person TEXT NOT NULL REFERENCES people ON DELETE CASCADE, board TEXT NOT NULL REFERENCES boards ON DELETE CASCADE, starred INTEGER NOT NULL, folder TEXT REFERENCES folders ON DELETE SET NULL, PRIMARY KEY (person, board)) STRICT;
   CREATE TABLE versions (board TEXT NOT NULL REFERENCES boards ON DELETE CASCADE, revision INTEGER NOT NULL, name TEXT NOT NULL, by_name TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (board, revision)) STRICT;
   CREATE TABLE previews (board TEXT PRIMARY KEY REFERENCES boards ON DELETE CASCADE, revision INTEGER NOT NULL, preview TEXT NOT NULL, words TEXT NOT NULL, searched TEXT NOT NULL) STRICT;`,
  // Which comments and replies each person has seen.
  `CREATE TABLE seen_comments (person TEXT NOT NULL REFERENCES people ON DELETE CASCADE, board TEXT NOT NULL REFERENCES boards ON DELETE CASCADE, ids TEXT NOT NULL, PRIMARY KEY (person, board)) STRICT;`,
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
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000')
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
    if (at > steps.length) throw new Error('This database was written by a newer version of Agent Whiteboard')
    for (const step of steps.slice(at)) db.exec(step)
    db.exec(`PRAGMA user_version = ${steps.length}`)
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
