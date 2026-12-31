import { createHash } from 'node:crypto'
import type { Sql } from '@agent-kit/database'
import { Change, mustBe } from '@agent-whiteboard/engine'
import { Schema, Struct } from 'effect'

const recorded = Change.fields.recorded
/** What plays a change again, and what takes it back. */
const forward = Schema.Struct(Struct.pick(recorded.fields, ['edits', 'results'])),
  backward = Schema.Struct(Struct.pick(recorded.fields, ['undo', 'resultsBefore']))
/** A change with the places it touched, but without what it did there, which can be large pictures. */
const past = Schema.Struct({ ...Change.fields, recorded: Schema.Struct(Struct.pick(recorded.fields, ['touched'])) })
export type Past = typeof past.Type
const said = Schema.Struct(Struct.omit(Change.fields, ['recorded', 'changeId', 'session']))
/** Without what was done and then undone again: the board is as if that had never been. */
export function lasting(changes: readonly Past[]): readonly Past[] {
  const gone = new Set<string>(),
    there = new Set(changes.map(({ id }) => id))
  return changes
    .toReversed()
    .filter(({ id, undoes }) => {
      if (gone.has(id)) return false
      if (undoes.length === 0 || !undoes.every((one) => there.has(one))) return true
      for (const one of undoes) gone.add(one)
      return false
    })
    .reverse()
}

/** Says whether two requests asked for the same. */
export const digest = (wanted: unknown): string => createHash('sha256').update(inOrder(wanted)).digest('base64url')
/** JSON that is the same whatever order the fields were written in. */
const inOrder = (value: unknown): string =>
  JSON.stringify(value, (_name, part: unknown) =>
    typeof part === 'object' && part !== null && !Array.isArray(part)
      ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)))
      : part,
  )

/**
 * How a change is saved: what it did is apart from what is said about it, because it can be large and is not always
 * wanted. `asked` is what an agent asked for. Changes of the page and older ones are saved without it.
 */
export function inParts({ recorded, ...about }: Change & { readonly asked?: string | undefined }) {
  const { edits, results, undo, resultsBefore, ...rest } = recorded
  return {
    ...{ by_name: about.byName, via: about.via },
    about: JSON.stringify({ ...about, recorded: rest }),
    forward: JSON.stringify({ edits, results }),
    backward: JSON.stringify({ undo, resultsBefore }),
  }
}
const whole = 'c.about, c.forward, c.backward'
interface Whole {
  readonly about: string
  readonly forward: string
  readonly backward: string
}
function changeIn(row: Whole): Change {
  const { recorded, ...about } = JSON.parse(row.about)
  return mustBe(Change, {
    ...about,
    recorded: { ...recorded, ...JSON.parse(row.forward), ...JSON.parse(row.backward) },
  })
}

export async function changeAfter(sql: Sql, board: string, revision: number): Promise<Change | undefined> {
  const row = await sql.one<Whole>(
    `SELECT ${whole} FROM changes c WHERE board = $1 AND revision > $2 ORDER BY revision LIMIT 1`,
    [board, revision],
  )
  return row && changeIn(row)
}
export async function changeWith(sql: Sql, board: string, id: string): Promise<Change | undefined> {
  const row = await sql.one<Whole>(`SELECT ${whole} FROM changes c WHERE board = $1 AND id = $2`, [board, id])
  return row && changeIn(row)
}
/** The change that a person made with this ID of theirs, with the agent that asked for it and what it asked for. */
const asking = Schema.Struct({ asked: Schema.optional(Schema.String) })
export async function changeSentAs(sql: Sql, board: string, person: string, changeId: string) {
  const row = await sql.one<Whole & { connection: string | null }>(
    `SELECT ${whole}, o.connection FROM changes c
     LEFT JOIN board_outcomes o ON o.board = c.board AND o.revision = c.revision
     WHERE c.board = $1 AND c.by = $2 AND c.change_id = $3`,
    [board, person, changeId],
  )
  if (row === undefined) return undefined
  const { asked } = mustBe(asking, JSON.parse(row.about))
  return { change: changeIn(row), agent: row.connection, asked }
}
export async function changesSince(sql: Sql, board: string, revision: number): Promise<readonly Past[]> {
  const rows = await sql.all<Pick<Whole, 'about'>>(
    'SELECT about FROM changes WHERE board = $1 AND revision > $2 ORDER BY revision',
    [board, revision],
  )
  return rows.map(({ about }) => mustBe(past, JSON.parse(about)))
}

export interface HistoryPart {
  readonly before?: number | undefined
  readonly limit?: number
  /** An agent is another author than its person. */
  readonly author?: { readonly by: string; readonly byName: string } | undefined
}
/** Newest first, without what each change did. */
export async function historyOf(
  sql: Sql,
  board: string,
  { before = Number.MAX_SAFE_INTEGER, limit = 50, author }: HistoryPart = {},
) {
  const rows = await sql.all<Pick<Whole, 'about'>>(
    `SELECT about FROM changes
     WHERE board = $1 AND revision < $2 AND ($3::text IS NULL OR (by = $3 AND by_name = $4))
     ORDER BY revision DESC LIMIT $5`,
    [board, before, author?.by ?? null, author?.byName ?? null, limit],
  )
  return rows.map(({ about }) => mustBe(said, JSON.parse(about)))
}

/** So many changes are read at once, and fewer if they are large. One can have 40 MB of pictures. */
const atOnce = { rows: 200, bytes: 8_000_000 }
/**
 * What plays the changes after `from` again, up to `to`. Where `to` is before `from`, what takes them back, and `at` is
 * the revision that this leads to.
 */
export async function* stepsBetween(sql: Sql, board: string, from: number, to: number) {
  const isForward = to >= from,
    [what, order, next] = isForward
      ? (['forward', 'ASC', 'revision > $2 AND revision <= $3'] as const)
      : (['backward', 'DESC', 'revision <= $2 AND revision > $3'] as const)
  for (let at = from; at !== to; ) {
    const rows = await sql.all<{ revision: number; step: string }>(
      `SELECT revision, step FROM (
         SELECT revision, step, sum(octet_length(step)) OVER (ORDER BY revision ${order}) - octet_length(step) AS before
         FROM (SELECT revision, ${what} AS step FROM changes WHERE board = $1 AND ${next}
               ORDER BY revision ${order} LIMIT ${atOnce.rows}) AS next
       ) AS part WHERE before < ${atOnce.bytes} ORDER BY revision ${order}`,
      [board, at, to],
    )
    if (rows.length === 0) throw new Error(`Board ${board} has no changes between revisions ${at} and ${to}`)
    for (const { revision, step } of rows) {
      at = isForward ? revision : revision - 1
      const read: unknown = JSON.parse(step)
      yield isForward ? { at, forward: mustBe(forward, read) } : { at, backward: mustBe(backward, read) }
    }
  }
}
