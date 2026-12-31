import { zstdCompressSync } from 'node:zlib'
import type { SqliteSource } from '@agent-kit/database'
import { inParts } from './rules/changes.ts'
import { cut } from './rules/parts.ts'

/** Databases from before version 0.3 had accounts of their own, and nobody in them is anybody here. */
export const first = 7
/**
 * How versions up to 0.7 made their SQLite file. These steps only bring such a file up to date before its data moves to
 * Postgres. They are complete: a new column or table goes into `store.ts`.
 */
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

/** Runs on a copy of the file. */
const upgrade: NonNullable<SqliteSource['upgrade']> = (db) => {
  const at = Number(db.prepare('PRAGMA user_version').get()?.['user_version'] ?? 0)
  if (at > 0 && at < first)
    throw new Error('This database is from before version 0.3, which knows people in another way. Use a new file')
  const done = at === 0 ? 0 : at - first + 1
  if (done > steps.length) throw new Error('This database was written by a newer version of Agent Whiteboard')
  for (const step of steps.slice(done)) db.exec(step)
  // Snapshots become files, and the order of private notes a number.
  db.exec(`CREATE TABLE files (key TEXT PRIMARY KEY, size INTEGER NOT NULL, bytes BLOB NOT NULL);
    CREATE TABLE snapshots (board TEXT PRIMARY KEY, revision INTEGER NOT NULL, parts INTEGER NOT NULL);
    ALTER TABLE drafts ADD COLUMN number INTEGER;
    UPDATE drafts SET number = rowid;`)
  const file = db.prepare('INSERT INTO files VALUES (?, ?, ?)'),
    snapshot = db.prepare('INSERT INTO snapshots VALUES (?, ?, ?)'),
    contents = db.prepare('SELECT snapshot, snapshot_at FROM boards WHERE id = ?')
  for (const { id } of db.prepare('SELECT id FROM boards').all()) {
    const board = String(id),
      row = contents.get(board),
      revision = Number(row?.['snapshot_at'])
    if (!(row?.['snapshot'] instanceof Uint8Array)) throw new Error('This board has no snapshot')
    const parts = cut(zstdCompressSync(row['snapshot']))
    for (const [at, part] of parts.entries()) file.run(`${board}/${revision}/${at}`, part.length, part)
    snapshot.run(board, revision, parts.length)
  }
  db.exec('ALTER TABLE boards DROP COLUMN snapshot; ALTER TABLE boards DROP COLUMN snapshot_at')
}

/** How the file of an earlier version is taken over. */
export const earlierVersions: SqliteSource = {
  upgrade,
  // Each after the ones it refers to.
  tables: [
    ...['files', 'boards', 'snapshots', 'shares', 'changes', 'board_outcomes', 'versions', 'previews'],
    ...['timers', 'votes', 'ballots', 'rounds', 'drafts', 'templates', 'folders', 'filed', 'seen_comments'],
  ],
  convert: {
    changes: ({ content, ...row }) => ({ ...row, ...inParts(JSON.parse(String(content))) }),
  },
}
