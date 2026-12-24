import {
  type Attempt,
  atLeast,
  type Board,
  type BoardReader,
  board as boardType,
  Change,
  type Context,
  copyBoard,
  type Guard,
  isRefusal,
  type LiveEvent,
  OpenArtifact,
  type RawEdit,
  type Recorded,
  type Refusal,
  type Role,
  refuse,
  roles,
  type SentChange,
  type SentUndo,
} from '@agent-whiteboard/engine'
import { z } from 'zod'
import type { Actor } from './people.ts'
import { signedByAnother } from './signed.ts'
import type { Store } from './store.ts'
import { newId } from './tokens.ts'
import { weightOf } from './weight.ts'

type File = OpenArtifact<BoardReader, Board>
interface Held {
  readonly file: File
  revision: number
  weight: number
}
interface Said {
  readonly changeId: string
  readonly connection: string
  readonly says: string
  readonly undoes?: readonly string[]
}
type Listener = (board: string, event: LiveEvent, only?: string) => void
export type Uploads = (person: string, id: string) => Uint8Array | undefined

/** Changes between two saved snapshots. Opening a board plays at most this many again. */
const snapshotEvery = 50
const openAtOnce = 100
const mostFrames = 20_000
/** Letters in a saved board. A board far above this could not be saved any more, and few would fit in memory. */
const mostWeight = 200_000_000
const openWeight = 500_000_000
const role = z.enum(roles)
const settle = () => ({ now: new Date().toISOString(), fresh: 'no' as const })
const notThere = () => refuse('not_there', 'There is no such board, or you have no access to it')

export class Boards {
  readonly #store: Store
  readonly #uploads: Uploads
  readonly #open = new Map<string, Held>()
  readonly #listeners = new Set<Listener>()
  readonly #mostWeight: number
  constructor(store: Store, uploads: Uploads, most = mostWeight) {
    this.#store = store
    this.#mostWeight = most
    this.#uploads = uploads
  }
  readonly listen = (listener: Listener): void => {
    this.#listeners.add(listener)
  }
  #tell(board: string, event: LiveEvent, only?: string): void {
    for (const listener of this.#listeners) listener(board, event, only)
  }

  roleOf(board: string, person: string): Role | undefined {
    const row = this.#store.one(
      'SELECT m.role FROM members m JOIN boards b ON b.id = m.board WHERE m.board = ? AND m.person = ? AND b.deleted IS NULL',
      board,
      person,
    )
    return row === undefined ? undefined : role.parse(row['role'])
  }
  /** What the actor may do here, or why they may not. */
  access(actor: Actor, board: string, needs: Role = 'viewer'): Role | Refusal {
    const has = this.roleOf(board, actor.person.id)
    if (has === undefined) return notThere()
    if (!atLeast(has, needs)) return refuse('not_allowed', `You are ${has} of this board, and this needs ${needs}`)
    if (needs !== 'viewer' && !actor.mayEdit) return refuse('not_allowed', 'This key is for reading only')
    return has
  }

  list(actor: Actor) {
    return this.#store
      .all(
        `SELECT b.id, b.title, b.updated, b.revision, m.role FROM boards b JOIN members m ON m.board = b.id
         WHERE m.person = ? AND b.deleted IS NULL ORDER BY b.updated DESC`,
        actor.person.id,
      )
      .map((row) => ({
        id: String(row['id']),
        title: String(row['title']),
        updated: String(row['updated']),
        revision: Number(row['revision']),
        role: role.parse(row['role']),
      }))
  }
  create(actor: Actor, title: string, snapshot: Uint8Array = boardType.empty(title)): string | Refusal {
    if (!actor.mayEdit) return refuse('not_allowed', 'This key is for reading only')
    const id = newId('a_'),
      now = new Date().toISOString()
    this.#store.together(() => {
      this.#store.run('INSERT INTO boards VALUES (?, ?, 0, ?, 0, ?, ?, NULL)', id, title, snapshot, now, now)
      this.#store.run("INSERT INTO members VALUES (?, ?, 'owner')", id, actor.person.id)
    })
    return id
  }
  duplicate(actor: Actor, board: string, title: string): string | Refusal {
    const may = this.access(actor, board)
    if (isRefusal(may)) return may
    const copy = copyBoard(this.#held(board).file.save(), title, () => newId(''))
    return isRefusal(copy) ? copy : this.create(actor, title, copy)
  }
  rename(actor: Actor, board: string, title: string): Refusal | undefined {
    const may = this.access(actor, board, 'editor')
    if (isRefusal(may)) return may
    this.#store.run('UPDATE boards SET title = ? WHERE id = ?', title, board)
    for (const member of this.members(board)) this.#tell(board, { kind: 'board', title, role: member.role }, member.id)
    return undefined
  }
  delete(actor: Actor, board: string): Refusal | undefined {
    const may = this.access(actor, board, 'owner')
    if (isRefusal(may)) return may
    this.#store.run('UPDATE boards SET deleted = ? WHERE id = ?', new Date().toISOString(), board)
    this.#open.delete(board)
    this.#tell(board, { kind: 'closed', why: 'deleted' })
    return undefined
  }
  deleted(actor: Actor) {
    return this.#store
      .all(
        `SELECT b.id, b.title, b.deleted FROM boards b JOIN members m ON m.board = b.id
         WHERE m.person = ? AND m.role = 'owner' AND b.deleted IS NOT NULL ORDER BY b.deleted DESC`,
        actor.person.id,
      )
      .map((row) => ({ id: String(row['id']), title: String(row['title']), deleted: String(row['deleted']) }))
  }
  bringBack(actor: Actor, board: string): Refusal | undefined {
    if (!this.deleted(actor).some(({ id }) => id === board)) return notThere()
    this.#store.run('UPDATE boards SET deleted = NULL WHERE id = ?', board)
    return undefined
  }

  members(board: string) {
    return this.#store
      .all(
        'SELECT p.id, p.name, p.email, m.role FROM members m JOIN people p ON p.id = m.person WHERE m.board = ? ORDER BY p.name',
        board,
      )
      .map((row) => ({
        id: String(row['id']),
        name: String(row['name']),
        email: String(row['email']),
        role: role.parse(row['role']),
      }))
  }
  /** Gives, changes or takes away somebody's access. A board always keeps an owner. */
  setMember(actor: Actor, board: string, person: string, next: Role | undefined): Refusal | undefined {
    return this.#store.together(() => {
      const leaving = next === undefined && person === actor.person.id
      const may = this.access(actor, board, leaving ? 'viewer' : 'owner')
      if (isRefusal(may)) return may
      const owners = this.members(board).filter((member) => member.role === 'owner')
      if (next !== 'owner' && owners.length === 1 && owners[0]?.id === person)
        return refuse('invalid', 'Make somebody else an owner first')
      if (next === undefined) this.#store.run('DELETE FROM members WHERE board = ? AND person = ?', board, person)
      else this.#store.run('INSERT OR REPLACE INTO members VALUES (?, ?, ?)', board, person, next)
      // A link that was sent before must not give back what is taken away here.
      this.#store.run(
        'DELETE FROM invites WHERE board = ? AND email = (SELECT email FROM people WHERE id = ?)',
        board,
        person,
      )
      const title = this.title(board)
      this.#tell(
        board,
        next === undefined ? { kind: 'closed', why: 'no_access' } : { kind: 'board', title, role: next },
        person,
      )
      return undefined
    })
  }
  title(board: string): string {
    return String(this.#store.one('SELECT title FROM boards WHERE id = ?', board)?.['title'])
  }

  #held(board: string): Held {
    const known = this.#open.get(board)
    if (known !== undefined) {
      this.#open.delete(board)
      this.#open.set(board, known)
      return known
    }
    const row = this.#store.one('SELECT snapshot, snapshot_at, revision FROM boards WHERE id = ?', board)
    if (!(row?.['snapshot'] instanceof Uint8Array)) throw new Error('This board has no snapshot')
    const file = new OpenArtifact(boardType, row['snapshot'])
    for (const change of this.changesAfter(board, Number(row['snapshot_at']))) file.replay(change.recorded)
    const held = { file, revision: Number(row['revision']), weight: weightOf(file.reader) }
    this.#open.set(board, held)
    let weight = [...this.#open.values()].reduce((sum, one) => sum + one.weight, 0)
    for (const [oldest, one] of this.#open) {
      if (one === held || (this.#open.size <= openAtOnce && weight <= openWeight)) break
      this.#open.delete(oldest)
      weight -= one.weight
    }
    return held
  }
  /** Callers have checked access. */
  read(board: string): {
    readonly reader: BoardReader
    readonly revision: number
    readonly snapshot: () => Uint8Array
  } {
    const { file, revision } = this.#held(board)
    return { reader: file.reader, revision, snapshot: () => file.save() }
  }
  changeAfter(board: string, revision: number): Change | undefined {
    const row = this.#store.one(
      'SELECT content FROM changes WHERE board = ? AND revision > ? ORDER BY revision LIMIT 1',
      board,
      revision,
    )
    return row === undefined ? undefined : changeIn(row)
  }
  changesAfter(board: string, revision: number): readonly Change[] {
    return this.#store
      .all('SELECT content FROM changes WHERE board = ? AND revision > ? ORDER BY revision', board, revision)
      .map((row) => changeIn(row))
  }
  history(board: string, before = Number.MAX_SAFE_INTEGER, limit = 50) {
    return this.#store
      .all(
        'SELECT content FROM changes WHERE board = ? AND revision < ? ORDER BY revision DESC LIMIT ?',
        board,
        before,
        limit,
      )
      .map((row) => {
        const { id, revision, by, byName, via, at, says, undoes } = changeIn(row)
        return { id, revision, by, byName, via, at, says, undoes }
      })
  }

  /** A change that a browser worked out on its own copy. */
  change(actor: Actor, board: string, sent: SentChange): Change | Refusal {
    return this.#write(actor, board, sent, (file, may) => {
      const no =
        signedByAnother(file.reader, sent.edits, { id: actor.person.id, name: actor.shownAs }, may) ??
        this.#roleFor(sent.edits, may)
      if (no !== undefined) return no
      return file.accept(
        sent.edits,
        settle(),
        this.#guard(
          file,
          board,
          sent.baseRevision,
          (by) => by.by === actor.person.id && by.session === sent.connection,
        ),
      )
    })
  }
  /** Named edits, as an agent writes them. */
  edit(
    actor: Actor,
    board: string,
    {
      changeId,
      says,
      edits,
      baseRevision,
    }: { changeId: string; says: string; edits: readonly RawEdit[]; baseRevision: number },
  ): Change | Refusal {
    return this.#write(actor, board, { changeId, says, connection: 'agent' }, (file, may) => {
      const context: Context = {
        ids: { next: () => newId('') },
        author: actor.person.id,
        authorName: actor.shownAs,
        isOwner: may === 'owner',
        now: new Date().toISOString(),
        upload: (id) => this.#uploads(actor.person.id, id),
      }
      return (
        this.#roleFor(edits, may) ??
        file.request(
          edits,
          context,
          settle(),
          this.#guard(file, board, baseRevision, () => false),
        )
      )
    })
  }
  undo(actor: Actor, board: string, sent: SentUndo): Change | Refusal {
    const says = 'Undo'
    return this.#write(actor, board, { ...sent, says, undoes: [sent.undoes] }, (file, may) => {
      const row = this.#store.one('SELECT content FROM changes WHERE board = ? AND id = ?', board, sent.undoes),
        change = row === undefined ? undefined : changeIn(row)
      if (change === undefined) return refuse('deleted', 'There is no such change')
      if (change.by !== actor.person.id)
        return refuse('not_allowed', `${change.byName} made this change. You can undo your own`)
      const later = this.changesAfter(board, change.revision)
      if (later.some((one) => one.undoes.includes(change.id)))
        return refuse('changed_since', 'This change is undone already')
      const guard = this.#guard(file, board, change.revision, (by) => by.by === actor.person.id)
      const no = this.#roleFor(change.recorded.edits, may)
      if (no !== undefined) return no
      const undone = file.accept(change.recorded.undo, settle(), guard, 'undo')
      return 'refusal' in undone && undone.refusal.refused === 'changed_since'
        ? refuse('changed_since', 'Somebody changed this afterwards, so it can no longer be undone')
        : undone
    })
  }
  /** Puts the board back as it was, as one new change that can be undone. */
  restore(actor: Actor, board: string, revision: number, changeId: string): Change | Refusal {
    return this.#write(
      actor,
      board,
      { changeId, connection: 'restore', says: `Restore version ${revision}` },
      (file, may) => {
        if (!atLeast(may, 'editor')) return refuse('not_allowed', 'Only editors can restore an earlier version')
        const undone = [...this.changesAfter(board, revision)].reverse().flatMap((change) => change.recorded.undo)
        return undone.length === 0
          ? refuse('invalid', 'The board is at this version already')
          : file.accept(undone, settle(), {}, 'undo')
      },
    )
  }

  #roleFor(edits: readonly { readonly edit: string }[], may: Role): Refusal | undefined {
    for (const { edit } of edits) {
      const needs = boardType.listed(edit)?.role ?? 'editor'
      if (!atLeast(may, needs)) return refuse('not_allowed', `You are ${may} of this board, and ${edit} needs ${needs}`)
    }
    return undefined
  }
  /** Refuses what meets a change that this author had not seen yet. */
  #guard(file: File, board: string, base: number, own: (change: Change) => boolean): Guard {
    const others = this.changesAfter(board, base).filter((change) => !own(change))
    return {
      allow: (touches) => {
        const met = others.find((change) => file.clashes(touches, change.recorded.touched))
        return met === undefined
          ? undefined
          : refuse('changed_since', `${met.byName} changed this in the meantime. Look at it again first`)
      },
    }
  }
  #write(
    actor: Actor,
    board: string,
    { changeId, connection, says, undoes = [] }: Said,
    make: (file: File, may: Role) => Recorded | Attempt | Refusal,
  ): Change | Refusal {
    const { id: person } = actor.person
    try {
      const done = this.#store.together(() => {
        const may = this.access(actor, board, 'commenter')
        if (isRefusal(may)) return may
        const before = this.#store.one(
          'SELECT content FROM changes WHERE board = ? AND by = ? AND change_id = ?',
          board,
          person,
          changeId,
        )
        if (before !== undefined) return { change: changeIn(before), isNew: false }
        const held = this.#held(board),
          recorded = make(held.file, may)
        if (isRefusal(recorded)) return recorded
        if ('refusal' in recorded) return recorded.refusal
        if (held.file.reader.frames.size > mostFrames) {
          held.file.takeBack(recorded)
          return refuse('too_large', `A board holds at most ${mostFrames} frames`)
        }
        const weight = weightOf(held.file.reader)
        if (weight > this.#mostWeight && weight > held.weight) {
          held.file.takeBack(recorded)
          return refuse('too_large', 'A board holds at most 200 MB. Take large pictures off it, or use another board')
        }
        const revision = held.revision + 1,
          at = new Date().toISOString(),
          id = newId('h_')
        const change = Change.parse({
          id,
          revision,
          changeId,
          by: person,
          byName: actor.shownAs,
          via: actor.via,
          session: connection,
          at,
          undoes,
          says,
          recorded,
        })
        this.#store.run(
          'INSERT INTO changes VALUES (?, ?, ?, ?, ?, ?)',
          board,
          revision,
          id,
          changeId,
          person,
          JSON.stringify(change),
        )
        this.#store.run('UPDATE boards SET revision = ?, updated = ? WHERE id = ?', revision, at, board)
        if (revision % snapshotEvery === 0)
          this.#store.run(
            'UPDATE boards SET snapshot = ?, snapshot_at = ? WHERE id = ?',
            held.file.save(),
            revision,
            board,
          )
        held.revision = revision
        held.weight = weight
        return { change, isNew: true }
      })
      if (isRefusal(done)) return done
      if (done.isNew) this.#tell(board, { kind: 'changed', change: done.change })
      return done.change
    } catch (error) {
      // The copy in memory may be ahead of what was saved.
      this.#open.delete(board)
      throw error
    }
  }
}
const changeIn = (row: Readonly<Record<string, unknown>>): Change => Change.parse(JSON.parse(String(row['content'])))
