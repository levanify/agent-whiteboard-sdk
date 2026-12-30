import { createHash } from 'node:crypto'
import { AccessError, type Principal, roleFrom, type Share } from '@agent-access/client'
import {
  type Attempt,
  atLeast,
  type Board,
  type BoardReader,
  boardSwap,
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
import { inBatch } from './batch-refusal.ts'
import type { Crowd } from './crowd.ts'
import { type Actor, mayOnlyRead } from './people.ts'
import { signedByAnother } from './signed.ts'
import type { Store } from './store.ts'
import { newId } from './tokens.ts'
import { mostWork, type Weight, weightOf } from './weight.ts'

type File = OpenArtifact<BoardReader, Board>
interface Held {
  readonly file: File
  revision: number
  weight: Weight
}
interface Said {
  readonly changeId: string
  readonly connection: string
  readonly says: string
  readonly undoes?: readonly string[]
  /** What an agent asked for. Changes of the page and older ones are saved without it. */
  readonly asked?: string
}
export interface HistoryPart {
  readonly before?: number | undefined
  readonly limit?: number
  readonly author?: { readonly by: string; readonly byName: string } | undefined
}
const said = Change.unwrap().omit({ recorded: true, changeId: true, session: true })
const recorded = Change.unwrap().shape.recorded.unwrap(),
  forward = recorded.pick({ edits: true, results: true }),
  backward = recorded.pick({ undo: true, resultsBefore: true })
/** A change with the places it touched, but without what it did there, which can be large pictures. */
const past = Change.unwrap().extend({ recorded: recorded.pick({ touched: true }) })
type Past = z.output<typeof past>
/** Where a new board belongs: in an organization, or where another board of this person is. */
export interface Place {
  readonly organization?: string | undefined
  readonly beside?: string | undefined
}
/** What happened to a board. Who has it open is told what that means for them. */
export type Happened = Extract<LiveEvent, { kind: 'changed' | 'closed' }> | { readonly kind: 'renamed' | 'shared' }
type Listener = (board: string, happened: Happened) => void
export type Uploads = (person: string, id: string) => Uint8Array | undefined

/** Changes between two saved snapshots. Opening a board plays at most this many again. */
const snapshotEvery = 50
const openAtOnce = 100
export const mostFrames = 20_000
/** Letters in a saved board. A board far above this could not be saved any more, and few would fit in memory. */
const mostWeight = 200_000_000
/** What the pictures that one change places take together. All that a person can have uploaded fits. */
const mostPlaced = 40 * 1024 * 1024
const openWeight = 500_000_000
const role = z.enum(roles)
const settle = () => ({ now: new Date().toISOString(), fresh: 'no' as const })
const overtaken = (name: string) =>
  refuse('changed_since', `${name} changed this in the meantime. Look at it again first`)
/** Whether a board may weigh this much. One that is too heavy already can still become lighter. */
function tooHeavy({ letters, work }: Weight, most: number, before: Weight = { letters: 0, work: 0 }) {
  if (letters > most && letters > before.letters)
    return refuse('too_large', 'A board holds at most 200 MB. Take large pictures off it, or use another board')
  return work > mostWork && work > before.work
    ? refuse(
        'too_large',
        'The formulas on this board are too much work. Give them smaller ranges, or use another board',
      )
    : undefined
}
const connectionOf = (actor: Actor) => (actor.via === 'agent' ? actor.identity.agent.id : null)
const notThere = () => refuse('not_there', 'There is no such board, or you have no access to it')

export class Boards {
  readonly #store: Store
  readonly #uploads: Uploads
  readonly #crowd: Crowd
  readonly #open = new Map<string, Held>()
  readonly #listeners = new Set<Listener>()
  readonly #mostWeight: number
  constructor(store: Store, uploads: Uploads, crowd: Crowd, most = mostWeight) {
    this.#store = store
    this.#crowd = crowd
    this.#mostWeight = most
    this.#uploads = uploads
  }
  readonly listen = (listener: Listener): void => {
    this.#listeners.add(listener)
  }
  #tell(board: string, happened: Happened): void {
    for (const listener of this.#listeners) listener(board, happened)
  }

  /** What the actor may do here, or why they may not. */
  access(actor: Actor, board: string, needs: Role = 'viewer'): Role | Refusal {
    const isThere = this.#store.one('SELECT 1 FROM boards WHERE id = ? AND deleted IS NULL', board) !== undefined
    const has = isThere ? roleFrom(this.#crowd.shares(board), actor.identity, { sharePublicly: false }) : null
    if (has === null) return notThere()
    this.#crowd.meet(board, actor.identity)
    if (!atLeast(has, needs)) return refuse('not_allowed', `You are ${has} of this board, and this needs ${needs}`)
    if (needs !== 'viewer' && !actor.mayEdit) return refuse('not_allowed', mayOnlyRead)
    return has
  }

  list(actor: Actor) {
    const all = this.#store
      .all(
        `SELECT b.id, b.title, b.created, b.updated, b.revision, s.role, f.starred, f.folder
         FROM boards b JOIN shares s ON s.board = b.id LEFT JOIN filed f ON f.board = b.id AND f.person = ?
         WHERE s.principal IN (SELECT value FROM json_each(?)) AND b.deleted IS NULL ORDER BY b.updated DESC`,
        actor.person.id,
        JSON.stringify(actor.identity.principals),
      )
      .map((row) => ({
        id: String(row['id']),
        title: String(row['title']),
        created: String(row['created']),
        updated: String(row['updated']),
        revision: Number(row['revision']),
        role: role.parse(row['role']),
        starred: row['starred'] === 1,
        folder: row['folder'] === null ? null : String(row['folder']),
      }))
    // Somebody can have a board in more than one way. The best one counts.
    const mine = new Map<string, (typeof all)[number]>()
    for (const board of all) {
      const { role } = mine.get(board.id) ?? board
      mine.set(board.id, atLeast(role, board.role) ? { ...board, role } : board)
    }
    return [...mine.values()]
  }
  /** Where a new board of this actor belongs: what they asked for, or their only organization, or nowhere but to them. */
  #home({ identity }: Actor, { organization: asked, beside }: Place): string | null | Refusal {
    const { organizations } = identity,
      [first] = organizations
    if (beside !== undefined) {
      const there = this.about(beside).organization
      return organizations.some(({ id }) => id === there) ? there : (first?.id ?? null)
    }
    if (asked === undefined && organizations.length > 1)
      return refuse(
        'invalid',
        `Say for which organization: ${organizations.map(({ id, name }) => `${id} (${name})`).join(', ')}`,
      )
    if (asked === undefined) return first?.id ?? null
    return organizations.some(({ id }) => id === asked)
      ? asked
      : refuse('not_allowed', 'You are not in that organization')
  }
  create(
    actor: Actor,
    title: string,
    { snapshot = boardType.empty(title), ...place }: Place & { readonly snapshot?: Uint8Array } = {},
  ): string | Refusal {
    if (!actor.mayEdit) return refuse('not_allowed', mayOnlyRead)
    const organization = this.#home(actor, place)
    if (isRefusal(organization)) return organization
    if (
      snapshot.length > this.#mostWeight ||
      Buffer.from(snapshot.buffer, snapshot.byteOffset, snapshot.length).includes('"formula":')
    ) {
      const no = tooHeavy(weightOf(new OpenArtifact(boardType, snapshot).reader), this.#mostWeight)
      if (no !== undefined) return no
    }
    const id = newId('a_'),
      now = new Date().toISOString()
    this.#store.together(() => {
      this.#store.run(
        `INSERT INTO boards (id, organization, title, revision, snapshot, snapshot_at, created, updated)
         VALUES (?, ?, ?, 0, ?, 0, ?, ?)`,
        id,
        organization,
        title,
        snapshot,
        now,
        now,
      )
      // As part of the organization, so that a board stays with it when this person leaves.
      const owner: Principal =
        organization === null ? `person:${actor.person.id}` : `member:${organization}:${actor.person.id}`
      this.#store.run("INSERT INTO shares VALUES (?, ?, 'owner')", id, owner)
    })
    return id
  }
  /** A new board of this person, beside the board as it is or as it was at an earlier revision. */
  duplicate(actor: Actor, board: string, title: string, revision?: number): string | Refusal {
    const may = this.access(actor, board)
    if (isRefusal(may)) return may
    const file = revision === undefined ? this.#held(board).file : this.at(board, revision)
    if (isRefusal(file)) return file
    const copy = copyBoard(file.save(), title, () => newId(''))
    if (isRefusal(copy)) return copy
    return this.create(actor, title, { beside: board, snapshot: copy })
  }
  rename(actor: Actor, board: string, title: string): Refusal | undefined {
    const may = this.access(actor, board, 'editor')
    if (isRefusal(may)) return may
    this.#store.run('UPDATE boards SET title = ? WHERE id = ?', title, board)
    this.#tell(board, { kind: 'renamed' })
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
        `SELECT DISTINCT b.id, b.title, b.deleted FROM boards b JOIN shares s ON s.board = b.id
         WHERE s.principal IN (SELECT value FROM json_each(?)) AND s.role = 'owner' AND b.deleted IS NOT NULL
         ORDER BY b.deleted DESC`,
        JSON.stringify(actor.identity.principals),
      )
      .map((row) => ({ id: String(row['id']), title: String(row['title']), deleted: String(row['deleted']) }))
  }
  bringBack(actor: Actor, board: string): Refusal | undefined {
    if (!this.deleted(actor).some(({ id }) => id === board)) return notThere()
    this.#store.run('UPDATE boards SET deleted = NULL WHERE id = ?', board)
    return undefined
  }
  /** Only out of the trash. All that belongs to the board goes with it. */
  deleteForever(actor: Actor, board: string): Refusal | undefined {
    if (!this.deleted(actor).some(({ id }) => id === board)) return notThere()
    this.#store.run('DELETE FROM boards WHERE id = ?', board)
    this.#open.delete(board)
    return undefined
  }

  /** Who can open it, as far as is known. Callers have waited for `crowd.load`, and checked access. */
  members(board: string) {
    return this.#crowd.known(board)
  }
  shares(board: string): Share[] {
    return this.#crowd.shares(board)
  }
  /** Callers have checked that an owner asks. Two owners can do this at once, so the last one is counted here. */
  share(board: string, { principal, role }: Share): void {
    this.#keepingAnOwner(board, () =>
      this.#store.run('INSERT OR REPLACE INTO shares VALUES (?, ?, ?)', board, principal, role),
    )
  }
  unshare(board: string, principal: Principal): void {
    this.#keepingAnOwner(board, () =>
      this.#store.run('DELETE FROM shares WHERE board = ? AND principal = ?', board, principal),
    )
  }
  #keepingAnOwner(board: string, change: () => void): void {
    this.#store.together(() => {
      change()
      if (!this.shares(board).some(({ role }) => role === 'owner'))
        throw new AccessError('conflict', 'Somebody has to own it. Make another person owner first.')
    })
    this.#tell(board, { kind: 'shared' })
  }
  /** Callers have checked access. */
  about(board: string): { readonly title: string; readonly organization: string | null } {
    const row = this.#store.one('SELECT title, organization FROM boards WHERE id = ?', board)
    return {
      title: String(row?.['title']),
      organization: typeof row?.['organization'] === 'string' ? row['organization'] : null,
    }
  }

  #held(board: string): Held {
    const known = this.#open.get(board)
    if (known !== undefined) {
      this.#open.delete(board)
      this.#open.set(board, known)
      return known
    }
    const revision = Number(this.#store.one('SELECT revision FROM boards WHERE id = ?', board)?.['revision']),
      file = this.at(board, revision)
    if (isRefusal(file)) throw new Error(file.message)
    const held = { file, revision, weight: weightOf(file.reader) }
    this.#open.set(board, held)
    let weight = [...this.#open.values()].reduce((sum, one) => sum + one.weight.letters, 0)
    for (const [oldest, one] of this.#open) {
      if (one === held || (this.#open.size <= openAtOnce && weight <= openWeight)) break
      this.#open.delete(oldest)
      weight -= one.weight.letters
    }
    return held
  }
  /** A copy of the board as it was after that change. Callers have checked access. */
  at(board: string, revision: number): File | Refusal {
    const row = this.#store.one('SELECT snapshot, snapshot_at, revision FROM boards WHERE id = ?', board)
    if (!(row?.['snapshot'] instanceof Uint8Array)) throw new Error('This board has no snapshot')
    if (revision > Number(row['revision'])) return refuse('deleted', 'This board has no such version')
    const file = new OpenArtifact(boardType, row['snapshot']),
      saved = Number(row['snapshot_at'])
    const steps = (without: string, order: string) =>
      this.#store.each(
        `SELECT json_remove(content -> '$.recorded', '$.touched', ${without}) AS recorded FROM changes
         WHERE board = ? AND revision > ? AND revision <= ? ORDER BY revision ${order}`,
        board,
        Math.min(revision, saved),
        Math.max(revision, saved),
      )
    if (revision >= saved)
      for (const row of steps("'$.undo'", 'ASC')) file.replay(forward.parse(JSON.parse(String(row['recorded']))))
    else
      for (const row of steps("'$.edits'", 'DESC')) file.takeBack(backward.parse(JSON.parse(String(row['recorded']))))
    return file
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
  /** The board as it is, or as it was at an earlier revision. Callers have checked access. */
  version(board: string, revision?: number): ReturnType<Boards['read']> | Refusal {
    if (revision === undefined) return this.read(board)
    const old = this.at(board, revision)
    return isRefusal(old) ? old : { reader: old.reader, revision, snapshot: () => old.save() }
  }
  /** The board for a job that waits for its turn. Until then nothing of it is kept, and access is asked for again. */
  atItsTurn(actor: Actor, board: string, version?: number) {
    const taken = {
      revision: 0,
      board: (): Uint8Array | Refusal => {
        const may = this.access(actor, board)
        if (isRefusal(may)) return may
        const seen = this.version(board, version)
        if (isRefusal(seen)) return seen
        taken.revision = seen.revision
        return seen.snapshot()
      },
    }
    return taken
  }
  changeAfter(board: string, revision: number): Change | undefined {
    const row = this.#store.one(
      'SELECT content FROM changes WHERE board = ? AND revision > ? ORDER BY revision LIMIT 1',
      board,
      revision,
    )
    return row === undefined ? undefined : changeIn(row)
  }
  #since(board: string, revision: number): readonly Past[] {
    return this.#store
      .all(
        `SELECT json_remove(content, '$.recorded.edits', '$.recorded.undo') AS content FROM changes
         WHERE board = ? AND revision > ? ORDER BY revision`,
        board,
        revision,
      )
      .map((row) => past.parse(JSON.parse(String(row['content']))))
  }
  /** Without what each change did, which can be large. An agent is another author than its person. */
  history(board: string, { before = Number.MAX_SAFE_INTEGER, limit = 50, author }: HistoryPart = {}) {
    return this.#store
      .all(
        `SELECT id, revision, by, content ->> '$.byName' AS byName, content ->> '$.via' AS via,
         content ->> '$.at' AS at, content ->> '$.says' AS says, content -> '$.undoes' AS undoes
         FROM changes WHERE board = ? AND revision < ? AND (? IS NULL OR (by = ? AND byName = ?))
         ORDER BY revision DESC LIMIT ?`,
        board,
        before,
        author?.by ?? null,
        author?.by ?? null,
        author?.byName ?? null,
        limit,
      )
      .map((row) => said.parse({ ...row, undoes: JSON.parse(String(row['undoes'])) }))
  }

  /** A change that a browser worked out on its own copy. */
  change(actor: Actor, board: string, sent: SentChange): Change | Refusal {
    return this.#write(actor, board, sent, (file, may) => {
      const no =
        signedByAnother(
          file.reader,
          sent.edits,
          { id: actor.person.id, name: actor.shownAs },
          may,
          this.members(board),
        ) ?? this.#roleFor(sent.edits, may)
      if (no !== undefined) return no
      const isOwn = (by: Past) => by.by === actor.person.id && by.session === sent.connection
      const done = file.accept(sent.edits, settle(), this.#guard(file, board, sent.baseRevision, isOwn))
      return 'refusal' in done ? this.#inTheMeantime(done.refusal, board, sent.baseRevision, isOwn) : done
    })
  }
  /** Says who was first. The person may have made this change hours ago, without a connection. */
  #inTheMeantime(refusal: Refusal, board: string, base: number, own: (change: Past) => boolean): Refusal {
    if (refusal.refused !== 'changed_since' && refusal.refused !== 'deleted') return refusal
    const names = new Set(
      this.#since(board, base)
        .filter((change) => !own(change))
        .map((change) => change.byName),
    )
    if (names.size === 0) return refusal
    if (refusal.refused === 'deleted') return refuse('deleted', 'This is not on the board any more')
    const [first = 'Somebody', second] = names,
      isNamed = [...names].some((name) => refusal.message === overtaken(name).message)
    return isNamed ? refusal : overtaken(second === undefined ? first : 'Somebody')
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
      asked: wanted = edits,
    }: {
      changeId: string
      says: string
      edits: readonly RawEdit[]
      baseRevision: number
      /** What was wanted, where the edits have new IDs or places each time. */
      asked?: unknown
    },
  ): Change | Refusal {
    const asked = createHash('sha256').update(inOrder(wanted)).digest('base64url')
    return this.#write(actor, board, { changeId, says, connection: 'agent', asked }, (file, may) => {
      let placed = 0
      const context: Context = {
        ids: { next: () => newId('') },
        author: actor.person.id,
        authorName: actor.shownAs,
        isOwner: may === 'owner',
        members: this.members(board),
        now: new Date().toISOString(),
        upload: (id) => {
          const picture = this.#uploads(actor.person.id, id)
          placed += picture?.length ?? 0
          return picture
        },
      }
      const no = this.#roleFor(edits, may)
      if (no !== undefined) return no
      const { revision } = this.#held(board)
      if (baseRevision > revision)
        return refuse('invalid', `This board is at revision ${revision}. Use the revision that read_board gives for it`)
      const { allow } = this.#guard(file, board, baseRevision, () => false),
        { weight } = this.#held(board)
      let count = file.reader.frames.size
      /** During the change and not only at its end: a few words can place a picture or copy a thousand frames. */
      const tooMuchSoFar = () => {
        if (placed > mostPlaced)
          return refuse('too_large', 'Place fewer pictures in one change, at most 40 MB together')
        const { size } = file.reader.frames
        if (size === count) return undefined
        count = size
        return this.#tooMuch(file.reader, weight)
      }
      const done = file.request(edits, context, settle(), {
        allow: (touches, edit, index) => allow?.(touches, edit, index) ?? tooMuchSoFar(),
      })
      return 'refusal' in done ? inBatch(done.refusal, done.index, edits, file.reader) : done
    })
  }
  /** Edits that the server worked out, so they may name anybody. `also` is saved in the same step, or neither is. */
  put(
    actor: Actor,
    board: string,
    { changeId, says, edits }: Pick<SentChange, 'changeId' | 'says' | 'edits'>,
    also: () => void,
  ): Change | Refusal {
    return this.#write(
      actor,
      board,
      { changeId, says, connection: 'server' },
      (file, may) => this.#roleFor(edits, may) ?? file.accept(edits, settle(), {}, 'undo'),
      also,
    )
  }
  undo(actor: Actor, board: string, sent: SentUndo): Change | Refusal {
    const says = 'Undo'
    return this.#write(actor, board, { ...sent, says, undoes: [sent.undoes] }, (file, may) => {
      const row = this.#store.one('SELECT content FROM changes WHERE board = ? AND id = ?', board, sent.undoes),
        change = row === undefined ? undefined : changeIn(row)
      if (change === undefined)
        return refuse('deleted', 'There is no such change. board_history has the IDs of all of them')
      if (change.by !== actor.person.id)
        return refuse('not_allowed', `${change.byName} made this change. You can undo your own`)
      const later = this.#since(board, change.revision)
      if (later.some((one) => one.undoes.includes(change.id)))
        return refuse('changed_since', 'This change is undone already')
      const guard = this.#guard(file, board, change.revision, (by) => by.by === actor.person.id)
      const no = this.#roleFor(change.recorded.edits, may)
      if (no !== undefined) return no
      const undone = file.accept(change.recorded.undo, settle(), guard, 'undo')
      return 'refusal' in undone && undone.refusal.refused === 'changed_since'
        ? refuse('changed_since', 'You or somebody else changed this afterwards, so it can no longer be undone')
        : undone
    })
  }
  /** Puts the board back as it was, as one new change that can be undone. `latest` is the newest revision the actor saw. */
  restore(
    actor: Actor,
    board: string,
    { revision, changeId, latest }: { revision: number; changeId: string; latest?: number | undefined },
  ): Change | Refusal {
    return this.#write(
      actor,
      board,
      { changeId, connection: 'restore', says: `Restore version ${revision}` },
      (file, may) => {
        if (!atLeast(may, 'editor')) return refuse('not_allowed', 'Only editors can restore an earlier version')
        if (latest !== undefined && latest !== this.#held(board).revision)
          return refuse('changed_since', 'The board has changed in the meantime. Look at it again first')
        const old = this.at(board, revision)
        if (isRefusal(old)) return old
        const step = boardSwap(file.reader, old.reader)
        return step === undefined
          ? refuse('invalid', 'The board is at this version already')
          : file.accept([step], settle(), {}, 'undo')
      },
    )
  }

  #tooMuch(reader: BoardReader, before: Weight): Refusal | undefined {
    return reader.frames.size > mostFrames
      ? refuse('too_large', `A board holds at most ${mostFrames} frames`)
      : tooHeavy(weightOf(reader), this.#mostWeight, before)
  }
  #roleFor(edits: readonly { readonly edit: string }[], may: Role): Refusal | undefined {
    for (const { edit } of edits) {
      const needs = boardType.listed(edit)?.role ?? 'editor'
      if (!atLeast(may, needs)) return refuse('not_allowed', `You are ${may} of this board, and ${edit} needs ${needs}`)
    }
    return undefined
  }
  /** Refuses what meets a change that this author had not seen yet. */
  #guard(file: File, board: string, base: number, own: (change: Past) => boolean): Guard {
    const others = lasting(this.#since(board, base)).filter((change) => !own(change))
    return {
      allow: (touches) => {
        const met = others.find((change) => file.clashes(touches, change.recorded.touched))
        return met === undefined ? undefined : overtaken(met.byName)
      },
    }
  }
  #write(
    actor: Actor,
    board: string,
    { changeId, connection, says, undoes = [], asked }: Said,
    make: (file: File, may: Role) => Recorded | Attempt | Refusal,
    also?: () => void,
  ): Change | Refusal {
    const { id: person } = actor.person
    try {
      const done = this.#store.together(() => {
        const may = this.access(actor, board, 'commenter')
        if (isRefusal(may)) return may
        const before = this.#store.one(
          'SELECT c.content,o.connection AS agent FROM changes c LEFT JOIN board_outcomes o ON c.board=o.board AND c.revision=o.revision WHERE c.board = ? AND c.by = ? AND c.change_id = ?',
          board,
          person,
          changeId,
        )
        if (before !== undefined) {
          if (before['agent'] != null && before['agent'] !== connectionOf(actor))
            return refuse('invalid', 'Use a new changeId for this connection')
          const change = changeIn(before),
            { asked: then = asked } = z
              .object({ asked: z.string().optional() })
              .parse(JSON.parse(String(before['content'])))
          return change.says === says && change.undoes.join() === undoes.join() && then === asked
            ? { change, isNew: false }
            : refuse('invalid', 'This changeId was used for something else. Give each change an ID of its own')
        }
        const held = this.#held(board),
          recorded = make(held.file, may)
        if (isRefusal(recorded)) return recorded
        if ('refusal' in recorded) return recorded.refusal
        const weight = weightOf(held.file.reader),
          no = this.#tooMuch(held.file.reader, held.weight)
        if (no !== undefined) {
          held.file.takeBack(recorded)
          return no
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
          'INSERT INTO changes (board, revision, id, change_id, by, content) VALUES (?, ?, ?, ?, ?, ?)',
          board,
          revision,
          id,
          changeId,
          person,
          JSON.stringify({ ...change, asked }),
        )
        this.#store.run(
          'INSERT INTO board_outcomes VALUES(?,?,?,?,?,?)',
          board,
          revision,
          connectionOf(actor),
          actor.via === 'agent' ? actor.trace : null,
          actor.via,
          at,
        )
        this.#store.run('UPDATE boards SET revision = ?, updated = ? WHERE id = ?', revision, at, board)
        if (revision % snapshotEvery === 0)
          this.#store.run(
            'UPDATE boards SET snapshot = ?, snapshot_at = ? WHERE id = ?',
            held.file.save(),
            revision,
            board,
          )
        also?.()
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
/** Without what was done and then undone again: the board is as if that had never been. */
function lasting(changes: readonly Past[]): readonly Past[] {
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
/** JSON that is the same whatever order the fields were written in. */
const inOrder = (value: unknown): string =>
  JSON.stringify(value, (_name, part: unknown) =>
    typeof part === 'object' && part !== null && !Array.isArray(part)
      ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)))
      : part,
  )
const changeIn = (row: Readonly<Record<string, unknown>>): Change => Change.parse(JSON.parse(String(row['content'])))
