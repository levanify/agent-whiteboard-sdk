import { AccessError, type Identity, type People, type Principal, type Share } from '@agent-access/client'
import { atLeast, type Member, type Role, roles } from '@agent-whiteboard/engine'
import { z } from 'zod'
import type { Store } from './store.ts'

const role = z.enum(roles)
/** As long as an identity is remembered, so that everything about one person changes within a minute. */
const fresh = 60_000
/** Whoever has a board open is met again every few seconds. */
const near = 30_000

/** What is kept of somebody who writes a private note: under which name, and what let them in. */
export const Writer = z.object({ name: z.string(), principals: z.array(z.string()) })
type Writer = z.infer<typeof Writer>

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
  readonly #store: Store
  readonly #people: People
  /** Shared by all boards: many are open to the same organization. */
  readonly #behind = new Map<Principal, { readonly people: readonly Member[]; readonly at: number }>()
  /**
   * Who was at a board or asked for just now. They may be missing above, in an organization of thousands.
   * Null for somebody who is gone, which is not the same as somebody who could not be asked for.
   */
  readonly #met = new Map<string, Map<string, { readonly writer: Writer | null; readonly at: number }>>()
  constructor(store: Store, people: People) {
    this.#store = store
    this.#people = people
  }
  shares(board: string): Share[] {
    return this.#store
      .all('SELECT principal, role FROM shares WHERE board = ?', board)
      .map((row) => ({ principal: String(row['principal']) as Principal, role: role.parse(row['role']) }))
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
      old = this.shares(board)
        .map(({ principal }) => principal)
        .filter((one) => now - (this.#behind.get(one)?.at ?? 0) >= fresh)
    try {
      for (let at = 0; at < old.length; at += 200)
        for (const { principal, people } of await this.#people.call('members', {
          principals: old.slice(at, at + 200),
        }))
          this.#behind.set(principal, { at: now, people: people.map(({ id, name }) => ({ id, name })) })
      const known = new Set(this.known(board).map(({ id }) => id))
      const writers = this.#writers(board).filter((id) => !known.has(id))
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
    const row = this.#store.one(
      'SELECT writer FROM drafts WHERE board = ? AND person = ? AND writer IS NOT NULL ORDER BY rowid DESC',
      board,
      person,
    )
    return row === undefined ? null : Writer.parse(JSON.parse(String(row['writer'])))
  }
  #writers(board: string): readonly string[] {
    return this.#store
      .all('SELECT DISTINCT person FROM drafts WHERE board = ?', board)
      .map((row) => String(row['person']))
  }
  /** Whether somebody wrote private notes who is not among these, and nobody could say why. */
  isUnsure(board: string, known: readonly OneOfThem[]): boolean {
    const there = new Set([...known.map(({ id }) => id), ...(this.#met.get(board)?.keys() ?? [])])
    return this.#writers(board).some((id) => !there.has(id))
  }
  /** By name. */
  known(board: string): readonly OneOfThem[] {
    const shares = this.shares(board),
      all = new Map<string, OneOfThem>()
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
