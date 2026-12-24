import { type Refusal, type Role, refuse } from '@agent-whiteboard/engine'
import type { Store } from './store.ts'
import { hashPassword, newId, newToken, passwordMatches, printOf } from './tokens.ts'

export interface Person {
  readonly id: string
  readonly name: string
  readonly email: string
}
/** Who asks: a person in the browser, or an agent that acts for one. */
export interface Actor {
  readonly person: Person
  readonly via: 'web' | 'agent'
  /** What others see beside a change. */
  readonly shownAs: string
  readonly mayEdit: boolean
}
const sessionLasts = 30 * 24 * 60 * 60_000
const inviteLasts = 14 * 24 * 60 * 60_000
/** Checked when nobody has the address, so that an answer takes as long as for a wrong password. */
const nobody = `${'00'.repeat(16)}:${'00'.repeat(32)}`

export class People {
  readonly #store: Store
  readonly #tries = new Map<string, { count: number; until: number }>()
  constructor(store: Store) {
    this.#store = store
  }
  get isEmpty(): boolean {
    return this.#store.one('SELECT 1 FROM people LIMIT 1') === undefined
  }

  /** The first person needs no invitation. Everybody else comes in through one. */
  async signUp(name: string, email: string, password: string, invite: string | undefined): Promise<string | Refusal> {
    const address = email.trim().toLowerCase()
    // A hash takes a lot of work. Nobody can ask for one without an invitation.
    const uninvited = this.#mayNotSignUp(address, invite)
    if (uninvited !== undefined) return uninvited
    const hash = await hashPassword(password)
    return this.#store.together(() => {
      const no = this.#mayNotSignUp(address, invite)
      if (no !== undefined) return no
      if (this.#store.one('SELECT 1 FROM people WHERE email = ?', address) !== undefined)
        return refuse('invalid', 'There is an account with this address. Sign in instead')
      const id = newId('u_')
      this.#store.run(
        'INSERT INTO people VALUES (?, ?, ?, ?, ?)',
        id,
        address,
        name.trim(),
        hash,
        new Date().toISOString(),
      )
      if (invite !== undefined) this.#join(id, invite)
      return this.#startSession(id)
    })
  }

  #mayNotSignUp(address: string, invite: string | undefined): Refusal | undefined {
    if (this.isEmpty) return undefined
    const invitation = invite === undefined ? undefined : this.#invitation(invite)
    if (invitation === undefined)
      return refuse('not_allowed', 'Ask somebody who uses this whiteboard for an invitation')
    return invitation['email'] === address
      ? undefined
      : refuse('not_allowed', 'This invitation is for another email address')
  }
  #invitation(token: string) {
    return this.#store.one(
      'SELECT email, board FROM invites WHERE token = ? AND expires > ?',
      printOf(token),
      Date.now(),
    )
  }
  /** Only the board of this link: nobody has checked that the address is really theirs. */
  #join(person: string, token: string): void {
    this.#store.run(
      'INSERT OR IGNORE INTO members SELECT board, ?, role FROM invites WHERE token = ?',
      person,
      printOf(token),
    )
    this.#store.run('DELETE FROM invites WHERE token = ?', printOf(token))
  }
  accept(person: Person, token: string): string | Refusal {
    return this.#store.together(() => {
      const invitation = this.#invitation(token)
      if (invitation === undefined) return refuse('deleted', 'This invitation is used or has ended. Ask for a new one')
      if (invitation['email'] !== person.email)
        return refuse('not_allowed', 'This invitation is for another email address')
      this.#join(person.id, token)
      return String(invitation['board'])
    })
  }

  async signIn(email: string, password: string): Promise<string | Refusal> {
    const address = email.trim().toLowerCase()
    if (this.#tooOften(address)) return refuse('too_many', 'Too many tries. Wait 15 minutes and try again')
    const row = this.#store.one('SELECT id, password FROM people WHERE email = ?', address)
    const matches = await passwordMatches(password, row === undefined ? nobody : String(row['password']))
    if (row === undefined || !matches) return refuse('not_allowed', 'The email address or password is wrong')
    this.#tries.delete(address)
    return this.#startSession(String(row['id']))
  }
  /** Counts before the password is checked, so that tries sent at the same time all count. */
  #tooOften(address: string): boolean {
    const now = Date.now()
    if (this.#tries.size > 10_000) for (const [key, { until }] of this.#tries) if (until < now) this.#tries.delete(key)
    const before = this.#tries.get(address)
    const tries = before === undefined || before.until < now ? { count: 0, until: now + 15 * 60_000 } : before
    tries.count++
    this.#tries.set(address, tries)
    return tries.count > 10
  }
  #startSession(person: string): string {
    const token = newToken()
    this.#store.run('DELETE FROM sessions WHERE expires < ?', Date.now())
    this.#store.run('INSERT INTO sessions VALUES (?, ?, ?)', printOf(token), person, Date.now() + sessionLasts)
    return token
  }
  signOut(token: string): void {
    this.#store.run('DELETE FROM sessions WHERE token = ?', printOf(token))
  }

  bySession(token: string): Actor | undefined {
    const row = this.#store.one(
      'SELECT p.id, p.name, p.email FROM sessions s JOIN people p ON p.id = s.person WHERE s.token = ? AND s.expires > ?',
      printOf(token),
      Date.now(),
    )
    if (row === undefined) return undefined
    const person = personOf(row)
    return { person, via: 'web', shownAs: person.name, mayEdit: true }
  }
  byKey(token: string): Actor | undefined {
    const row = this.#store.one(
      'SELECT p.id, p.name, p.email, k.id AS key, k.name AS agent, k.edits FROM keys k JOIN people p ON p.id = k.person WHERE k.token = ?',
      printOf(token),
    )
    if (row === undefined) return undefined
    this.#store.run('UPDATE keys SET used = ? WHERE id = ?', new Date().toISOString(), String(row['key']))
    const person = personOf(row)
    return { person, via: 'agent', shownAs: `${String(row['agent'])} for ${person.name}`, mayEdit: row['edits'] === 1 }
  }

  keys(person: string) {
    return this.#store
      .all('SELECT id, name, edits, created, used FROM keys WHERE person = ? ORDER BY created', person)
      .map((row) => ({
        id: row['id'],
        name: row['name'],
        edits: row['edits'] === 1,
        created: row['created'],
        used: row['used'],
      }))
  }
  /** The key itself is shown this once. */
  addKey(person: string, name: string, edits: boolean): string {
    const token = `awb_${newToken()}`
    this.#store.run(
      'INSERT INTO keys VALUES (?, ?, ?, ?, ?, ?, NULL)',
      newId('k_'),
      printOf(token),
      person,
      name,
      edits ? 1 : 0,
      new Date().toISOString(),
    )
    return token
  }
  removeKey(person: string, id: string): void {
    this.#store.run('DELETE FROM keys WHERE id = ? AND person = ?', id, person)
  }

  byEmail(email: string): Person | undefined {
    const row = this.#store.one('SELECT id, name, email FROM people WHERE email = ?', email.trim().toLowerCase())
    return row === undefined ? undefined : personOf(row)
  }
  /** A new link for the same address and board replaces the one before. */
  invite(email: string, board: string, role: Role): string {
    const token = newToken()
    this.#store.run(
      'INSERT OR REPLACE INTO invites VALUES (?, ?, ?, ?, ?)',
      printOf(token),
      email.trim().toLowerCase(),
      board,
      role,
      Date.now() + inviteLasts,
    )
    return token
  }
  /** The invitations to a board that nobody has used yet. Callers have checked that an owner asks. */
  invites(board: string) {
    return this.#store
      .all('SELECT email, role, expires FROM invites WHERE board = ? AND expires > ? ORDER BY email', board, Date.now())
      .map((row) => ({
        email: String(row['email']),
        role: String(row['role']),
        expires: new Date(Number(row['expires'])).toISOString(),
      }))
  }
  /** Its link opens nothing any more. */
  takeInviteBack(email: string, board: string): void {
    this.#store.run('DELETE FROM invites WHERE board = ? AND email = ?', board, email.trim().toLowerCase())
  }
}
const personOf = (row: Readonly<Record<string, unknown>>): Person => ({
  id: String(row['id']),
  name: String(row['name']),
  email: String(row['email']),
})
