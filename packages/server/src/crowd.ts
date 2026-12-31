import { AccessError, type Identity, type People, type Principal, type Share } from '@agent-access/client'
import type { Sql } from '@agent-kit/database'
import { atLeast, type Member, mustBe, type Role } from '@agent-whiteboard/engine'
import { Schema } from 'effect'

/** As long as an identity is remembered, so that everything about one person changes within a minute. */
const fresh = 60_000
/** Whoever has a board open is met again every few seconds. */
const near = 30_000

/** What is kept of somebody who writes a private note: under which name, and what let them in. */
export const Writer = Schema.Struct({ name: Schema.String, principals: Schema.Array(Schema.String) })
type Writer = typeof Writer.Type

export interface OneOfThem extends Member {
  readonly role: Role
}
export const writerIn = ({ person, principals }: Identity): Writer => ({
  name: person.name,
  principals: [...principals],
})

/**
 * The people behind the shares of a board: whom one can mention, whose name a note has, whose private notes count.
 * What somebody may do is never decided here, but in `boards.ts`, with what lets them in themselves.
 *
 * A change of a board cannot wait for an answer from elsewhere. So `load` asks first, and `known` tells what is known.
 */
export class Crowd {
  readonly #db: Sql
  readonly #people: People
  /** Shared by all boards: many are open to the same organization. */
  readonly #behind = new Map<Principal, { readonly people: readonly Member[]; readonly at: number }>()
  /**
   * Who was at a board or asked for just now. They may be missing above, in an organization of thousands.
   * Null for somebody who is gone, which is not the same as somebody who could not be asked for.
   */
  readonly #met = new Map<string, Map<string, { readonly writer: Writer | null; readonly at: number }>>()
  constructor(db: Sql, people: People) {
    this.#db = db
    this.#people = people
  }
  shares(board: string, sql = this.#db): Promise<readonly Share[]> {
    return sql.all<Share>('SELECT principal, role FROM shares WHERE board = $1 ORDER BY principal', [board])
  }
  /** An agent has less than its person, so it says nothing about them. */
  meet(board: string, identity: Identity): void {
    if (!('agent' in identity)) this.#remember(board, identity.person.id, writerIn(identity))
  }
  #remember(board: string, person: string, writer: Writer | null): void {
    const there = this.#met.get(board) ?? new Map()
    there.set(person, { writer, at: Date.now() })
    this.#met.set(board, there)
  }
  /** Asks for those whom we do not know, or not any more. Goes on with what it has if there is no answer. */
  async load(board: string): Promise<void> {
    const now = Date.now(),
      shares = await this.shares(board),
      old = shares.map(({ principal }) => principal).filter((one) => now - (this.#behind.get(one)?.at ?? 0) >= fresh)
    try {
      for (let at = 0; at < old.length; at += 200)
        for (const { principal, people } of await this.#people.call('members', {
          principals: old.slice(at, at + 200),
        }))
          this.#behind.set(principal, { at: now, people: people.map(({ id, name }) => ({ id, name })) })
      const known = new Set(this.known(board, shares).map(({ id }) => id))
      const writers = (await this.#writers(board)).filter((id) => !known.has(id))
      await Promise.all(writers.map(async (id) => this.#remember(board, id, await this.#ask(board, id))))
    } catch (error) {
      if (!(error instanceof AccessError) || error.code !== 'upstream') throw error
    }
  }
  /** An app that brings its own people may know nobody who is away. Then what let them in when they wrote counts. */
  async #ask(board: string, person: string): Promise<Writer | null> {
    const identity = await this.#people.identity(person)
    if (identity !== null) return writerIn(identity)
    if (this.#people.kind !== 'host') return null
    const row = await this.#db.one<{ writer: string }>(
      `SELECT writer FROM drafts WHERE board = $1 AND person = $2 AND writer IS NOT NULL
       ORDER BY number DESC LIMIT 1`,
      [board, person],
    )
    return row === undefined ? null : mustBe(Writer, JSON.parse(row.writer))
  }
  async #writers(board: string, sql = this.#db): Promise<readonly string[]> {
    const rows = await sql.all<{ person: string }>('SELECT DISTINCT person FROM drafts WHERE board = $1', [board])
    return rows.map(({ person }) => person)
  }
  /** Whether somebody wrote private notes who is not among these, and nobody could say why. */
  async isUnsure(sql: Sql, board: string, known: readonly OneOfThem[]): Promise<boolean> {
    const there = new Set([...known.map(({ id }) => id), ...(this.#met.get(board)?.keys() ?? [])])
    return (await this.#writers(board, sql)).some((id) => !there.has(id))
  }
  /** By name. */
  known(board: string, shares: readonly Share[]): readonly OneOfThem[] {
    const all = new Map<string, OneOfThem>()
    const add = ({ id, name }: Member, role: Role) => {
      const before = all.get(id)
      if (before === undefined || !atLeast(before.role, role)) all.set(id, { id, name, role })
    }
    for (const { principal, role } of shares)
      for (const one of this.#behind.get(principal)?.people ?? []) add(one, role)
    const there = this.#met.get(board)
    for (const [id, { writer, at }] of there ?? []) {
      if (Date.now() - at > near) there?.delete(id)
      else if (writer !== null)
        for (const { principal, role } of shares)
          if (writer.principals.includes(principal)) add({ id, name: writer.name }, role)
    }
    if (there?.size === 0) this.#met.delete(board)
    return [...all.values()].sort((a, b) => a.name.localeCompare(b.name))
  }
}
