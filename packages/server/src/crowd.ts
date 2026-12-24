import { AccessError, type Identity, type People, type Principal, roleFrom, type Share } from '@agent-access/client'
import { atLeast, type Member, type Role, roles } from '@agent-whiteboard/engine'
import { z } from 'zod'
import type { Store } from './store.ts'

const role = z.enum(roles)
/** As long as an identity is remembered, so that everything about one person changes within a minute. */
const fresh = 60_000
/** Whoever has a board open is met again every few seconds. */
const near = 30_000

export interface OneOfThem extends Member {
  readonly role: Role
}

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
  /** Who was at a board just now. They may be missing above, in an organization of thousands. */
  readonly #met = new Map<string, Map<string, { readonly identity: Identity; readonly at: number }>>()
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
    if ('agent' in identity) return
    const there = this.#met.get(board) ?? new Map()
    there.set(identity.person.id, { identity, at: Date.now() })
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
      const writers = this.#store
        .all('SELECT DISTINCT person FROM drafts WHERE board = ?', board)
        .map((row) => String(row['person']))
        .filter((id) => !known.has(id))
      for (const identity of await Promise.all(writers.map((id) => this.#people.identity(id))))
        if (identity !== null) this.meet(board, identity)
    } catch (error) {
      if (!(error instanceof AccessError) || error.code !== 'upstream') throw error
    }
  }
  /** By name. */
  known(board: string): readonly OneOfThem[] {
    const shares = this.shares(board),
      all = new Map<string, OneOfThem>()
    for (const { principal, role } of shares)
      for (const one of this.#behind.get(principal)?.people ?? []) {
        const before = all.get(one.id)
        if (before === undefined || !atLeast(before.role, role)) all.set(one.id, { ...one, role })
      }
    const there = this.#met.get(board)
    for (const [id, { identity, at }] of there ?? []) {
      if (Date.now() - at > near) there?.delete(id)
      const role = roleFrom(shares, identity, { sharePublicly: false })
      if (role !== null && !all.has(id)) all.set(id, { id, name: identity.person.name, role })
    }
    if (there?.size === 0) this.#met.delete(board)
    return [...all.values()].sort((a, b) => a.name.localeCompare(b.name))
  }
}
