import { AccessError, type Principal, roleFrom, type Share } from '@agent-access/client'
import type { Database, Sql, Transaction } from '@agent-kit/database'
import {
  type Attempt,
  atLeast,
  type BoardReader,
  boardSwap,
  board as boardType,
  Change,
  type Context,
  copyBoard,
  type Guard,
  isRefusal,
  type LiveEvent,
  mustBe,
  OpenArtifact,
  type RawEdit,
  type Recorded,
  type Refusal,
  type Role,
  refuse,
  type SentChange,
  type SentUndo,
} from '@agent-whiteboard/engine'
import {
  changeAfter,
  changeSentAs,
  changesSince,
  changeWith,
  digest,
  type HistoryPart,
  historyOf,
  inParts,
  lasting,
  type Past,
} from './changes.ts'
import type { Crowd, OneOfThem } from './crowd.ts'
import { type File, type Held, notThere, OpenBoards } from './open-boards.ts'
import { inBatch } from './rules/batch-refusal.ts'
import { type Actor, mayOnlyRead } from './rules/people.ts'
import { signedByAnother } from './rules/signed.ts'
import { newId } from './rules/tokens.ts'
import { mostWeight, tooHeavy, type Weight, weightOf } from './rules/weight.ts'
import type { Snapshots } from './snapshots.ts'

interface Said {
  readonly changeId: string
  readonly connection: string
  readonly says: string
  readonly undoes?: readonly string[] | undefined
  /** What an agent asked for. Changes of the page and older ones are saved without it. */
  readonly asked?: string | undefined
}
/** Where a new board belongs: in an organization, or where another board of this person is. */
export interface Place {
  readonly organization?: string | undefined
  readonly beside?: string | undefined
}
export interface About {
  readonly title: string
  readonly organization: string | null
  readonly revision: number
  readonly shares: readonly Share[]
}
/** While somebody changes a board or what belongs to it. Nobody else changes any of that until it is saved. */
export interface Turn {
  readonly actor: Actor
  readonly board: string
  readonly sql: Transaction
  readonly may: Role
  readonly about: About
  /** What to do once all is saved. It must not wait for anything. */
  readonly after: (then: () => void) => void
}
/** With the board in memory, which stays as it is until all is saved. */
export interface OpenTurn extends Turn {
  readonly held: Held
}
/** What happened to a board. Who has it open is told what that means for them. */
export type Happened =
  | Extract<LiveEvent, { kind: 'changed' | 'closed' }>
  | { readonly kind: 'renamed'; readonly title: string }
  | { readonly kind: 'shared'; readonly shares: readonly Share[] }
type Listener = (board: string, happened: Happened) => void
export type Uploads = (person: string, id: string) => Uint8Array | undefined
/** Works on the board, and gives what it did there. */
type Make = (file: File) => Recorded | Attempt | Refusal

export const mostFrames = 20_000
/** What the pictures that one change places take together. All that a person can have uploaded fits. */
const mostPlaced = 40 * 1024 * 1024
const settle = () => ({ now: new Date().toISOString(), fresh: 'no' as const })
const overtaken = (name: string) =>
  refuse('changed_since', `${name} changed this in the meantime. Look at it again first`)
const connectionOf = (actor: Actor) => (actor.via === 'agent' ? actor.identity.agent.id : null)

export class Boards {
  readonly #db: Database
  readonly #snapshots: Snapshots
  readonly #uploads: Uploads
  readonly crowd: Crowd
  readonly #open: OpenBoards
  readonly #listeners = new Set<Listener>()
  readonly #mostWeight: number
  constructor(db: Database, snapshots: Snapshots, uploads: Uploads, crowd: Crowd, most = mostWeight) {
    this.#db = db
    this.#snapshots = snapshots
    this.#open = new OpenBoards(db, snapshots)
    this.crowd = crowd
    this.#mostWeight = most
    this.#uploads = uploads
  }
  readonly listen = (listener: Listener): void => {
    this.#listeners.add(listener)
  }
  #tell(board: string, happened: Happened): void {
    for (const listener of this.#listeners) listener(board, happened)
  }
  /** Resolves when everything that was asked for is saved. */
  readonly settled = (): Promise<void> => this.#open.settled()
  /** Runs while nobody changes the board or anything that belongs to it. Nothing here may be called in it that does. */
  readonly turn = <T>(board: string, work: () => Promise<T>): Promise<T> => this.#open.turn(board, work)

  /** What the actor may do here, or why they may not. */
  async access(actor: Actor, board: string, needs: Role = 'viewer'): Promise<Role | Refusal> {
    return this.roleIn(await this.about(board), actor, board, needs)
  }
  /** The same, for whoever knows about the board already. */
  roleIn(
    about: Pick<About, 'shares'> | undefined,
    actor: Actor,
    board: string,
    needs: Role = 'viewer',
  ): Role | Refusal {
    const has = about === undefined ? null : roleFrom(about.shares, actor.identity, { sharePublicly: false })
    if (has === null) return notThere()
    this.crowd.meet(board, actor.identity)
    if (!atLeast(has, needs)) return refuse('not_allowed', `You are ${has} of this board, and this needs ${needs}`)
    if (needs !== 'viewer' && !actor.mayEdit) return refuse('not_allowed', mayOnlyRead)
    return has
  }
  /** Nothing if the board is not there or in the trash. */
  async about(board: string, sql: Sql = this.#db): Promise<About | undefined> {
    const rows = await sql.all<Omit<About, 'shares'> & Share>(
      `SELECT b.title, b.organization, b.revision, s.principal, s.role FROM boards b JOIN shares s ON s.board = b.id
       WHERE b.id = $1 AND b.deleted IS NULL ORDER BY s.principal`,
      [board],
    )
    const [first] = rows
    if (first === undefined) return undefined
    const { title, organization, revision } = first
    return { title, organization, revision, shares: rows.map(({ principal, role }) => ({ principal, role })) }
  }

  /** Runs when nobody else changes the board. All that `work` writes is saved, or nothing if it throws. */
  async #alone<T>(
    board: string,
    work: (sql: Transaction, after: (then: () => void) => void) => Promise<T>,
  ): Promise<T> {
    const after: (() => void)[] = []
    const done = await this.#db.transaction((sql) => work(sql, (then) => after.push(then)), { lock: `board:${board}` })
    for (const then of after) then()
    return done
  }
  /** Something about a board that is not on it. Refuses whoever may not do that. */
  alone<T>(actor: Actor, board: string, needs: Role, work: (turn: Turn) => Promise<T | Refusal>): Promise<T | Refusal> {
    return this.#open.turn(board, () => this.#asked(actor, board, needs, work))
  }
  /** The same, for what changes the board itself or depends on what is there. */
  open<T>(
    actor: Actor,
    board: string,
    needs: Role,
    work: (turn: OpenTurn) => Promise<T | Refusal>,
  ): Promise<T | Refusal> {
    return this.#open.turn(board, async () => {
      // Before anything is read from the disk for them.
      const may = this.#open.has(board) ? undefined : await this.access(actor, board, needs)
      if (isRefusal(may)) return may
      const held = await this.#open.load(board)
      try {
        return await this.#asked(actor, board, needs, async (turn) => {
          await this.#open.catchUp(turn.sql, board, held, turn.about.revision)
          return work({ ...turn, held })
        })
      } catch (error) {
        // Whether it was saved is not always known. The next one reads the board again.
        this.#open.drop(board)
        throw error
      }
    })
  }
  #asked<T>(actor: Actor, board: string, needs: Role, work: (turn: Turn) => Promise<T | Refusal>) {
    return this.#alone(board, async (sql, after) => {
      const about = await this.about(board, sql),
        may = this.roleIn(about, actor, board, needs)
      if (isRefusal(may) || about === undefined) return isRefusal(may) ? may : notThere()
      return work({ actor, board, sql, may, about, after })
    })
  }

  async list(actor: Actor) {
    const all = await this.#db.all<{
      id: string
      title: string
      created: string
      updated: string
      revision: number
      role: Role
      starred: boolean
      folder: string | null
    }>(
      `SELECT b.id, b.title, b.created, b.updated, b.revision, s.role, coalesce(f.starred, false) AS starred, f.folder
       FROM boards b JOIN shares s ON s.board = b.id LEFT JOIN filed f ON f.board = b.id AND f.person = $1
       WHERE s.principal = ANY($2) AND b.deleted IS NULL ORDER BY b.updated DESC, b.id, s.principal`,
      [actor.person.id, [...actor.identity.principals]],
    )
    // Somebody can have a board in more than one way. The best one counts.
    const mine = new Map<string, (typeof all)[number]>()
    for (const board of all) {
      const { role } = mine.get(board.id) ?? board
      mine.set(board.id, atLeast(role, board.role) ? { ...board, role } : board)
    }
    return [...mine.values()]
  }
  /** Where a new board of this actor belongs: what they asked for, or their only organization, or nowhere but to them. */
  async #home({ identity }: Actor, { organization: asked, beside }: Place): Promise<string | null | Refusal> {
    const { organizations } = identity,
      [first] = organizations
    if (beside !== undefined) {
      const there = (await this.about(beside))?.organization
      return organizations.some(({ id }) => id === there) ? (there ?? null) : (first?.id ?? null)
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
  async create(
    actor: Actor,
    title: string,
    { snapshot = boardType.empty(title), ...place }: Place & { readonly snapshot?: Uint8Array } = {},
  ): Promise<string | Refusal> {
    if (!actor.mayEdit) return refuse('not_allowed', mayOnlyRead)
    const organization = await this.#home(actor, place)
    if (isRefusal(organization)) return organization
    if (
      snapshot.length > this.#mostWeight ||
      Buffer.from(snapshot.buffer, snapshot.byteOffset, snapshot.length).includes('"formula":')
    ) {
      const no = tooHeavy(weightOf(new OpenArtifact(boardType, snapshot).reader), this.#mostWeight)
      if (no !== undefined) return no
    }
    const id = newId('a_'),
      now = new Date().toISOString(),
      contents = await this.#snapshots.upload(snapshot)
    // As part of the organization, so that a board stays with it when this person leaves.
    const owner: Principal =
      organization === null ? `person:${actor.person.id}` : `member:${organization}:${actor.person.id}`
    await this.#db.transaction(async (sql) => {
      await sql.run(
        'INSERT INTO boards (id, organization, title, revision, created, updated) VALUES ($1, $2, $3, 0, $4, $4)',
        [id, organization, title, now],
      )
      await contents.save(sql, id, 0)
      await sql.run("INSERT INTO shares (board, principal, role) VALUES ($1, $2, 'owner')", [id, owner])
    })
    return id
  }
  /** A new board of this person, beside the board as it is or as it was at an earlier revision. */
  async duplicate(actor: Actor, board: string, title: string, revision?: number): Promise<string | Refusal> {
    const may = await this.access(actor, board)
    if (isRefusal(may)) return may
    const seen = await this.version(board, revision)
    if (isRefusal(seen)) return seen
    const copy = copyBoard(seen.snapshot(), title, () => newId(''))
    if (isRefusal(copy)) return copy
    return this.create(actor, title, { beside: board, snapshot: copy })
  }
  rename(actor: Actor, board: string, title: string): Promise<Refusal | undefined> {
    return this.alone(actor, board, 'editor', async ({ sql, after }) => {
      await sql.run('UPDATE boards SET title = $1 WHERE id = $2', [title, board])
      after(() => this.#tell(board, { kind: 'renamed', title }))
      return undefined
    })
  }
  delete(actor: Actor, board: string): Promise<Refusal | undefined> {
    return this.alone(actor, board, 'owner', async ({ sql, after }) => {
      await sql.run('UPDATE boards SET deleted = $1 WHERE id = $2', [new Date().toISOString(), board])
      after(() => {
        this.#open.drop(board)
        this.#tell(board, { kind: 'closed', why: 'deleted' })
      })
      return undefined
    })
  }
  deleted(actor: Actor, sql: Sql = this.#db) {
    return sql.all<{ id: string; title: string; deleted: string }>(
      `SELECT DISTINCT b.id, b.title, b.deleted FROM boards b JOIN shares s ON s.board = b.id
       WHERE s.principal = ANY($1) AND s.role = 'owner' AND b.deleted IS NOT NULL ORDER BY b.deleted DESC, b.id`,
      [[...actor.identity.principals]],
    )
  }
  /** In the trash the owner decides, whatever else they may do now. */
  #trashed(actor: Actor, board: string, work: (sql: Sql) => Promise<unknown>): Promise<Refusal | undefined> {
    return this.#open.turn(board, () =>
      this.#alone(board, async (sql) => {
        if (!(await this.deleted(actor, sql)).some(({ id }) => id === board)) return notThere()
        await work(sql)
        return undefined
      }),
    )
  }
  bringBack(actor: Actor, board: string): Promise<Refusal | undefined> {
    return this.#trashed(actor, board, (sql) => sql.run('UPDATE boards SET deleted = NULL WHERE id = $1', [board]))
  }
  /** Only out of the trash. All that belongs to the board goes with it. */
  deleteForever(actor: Actor, board: string): Promise<Refusal | undefined> {
    return this.#trashed(actor, board, async (sql) => {
      await sql.run('DELETE FROM boards WHERE id = $1', [board])
      await this.#snapshots.remove(sql, board)
      this.#open.drop(board)
    })
  }

  /** Who can open it, as far as is known. Callers have waited for `crowd.load`, and checked access. */
  async members(board: string): Promise<readonly OneOfThem[]> {
    return this.crowd.known(board, await this.crowd.shares(board))
  }
  /**
   * Callers have checked that an owner asks. That was a moment ago, so `check` looks at the shares again, and throws
   * if somebody else has changed them so that this may not be done any more.
   */
  share(board: string, { principal, role }: Share, check: (shares: Share[]) => void): Promise<void> {
    return this.#changeShares(board, check, (sql) =>
      sql.run(
        `INSERT INTO shares (board, principal, role) VALUES ($1, $2, $3)
         ON CONFLICT (board, principal) DO UPDATE SET role = excluded.role`,
        [board, principal, role],
      ),
    )
  }
  unshare(board: string, principal: Principal, check: (shares: Share[]) => void): Promise<void> {
    return this.#changeShares(board, check, (sql) =>
      sql.run('DELETE FROM shares WHERE board = $1 AND principal = $2', [board, principal]),
    )
  }
  #changeShares(board: string, check: (shares: Share[]) => void, change: (sql: Sql) => Promise<number>): Promise<void> {
    return this.#open.turn(board, () =>
      this.#alone(board, async (sql, after) => {
        check([...(await this.crowd.shares(board, sql))])
        await change(sql)
        const shares = await this.crowd.shares(board, sql)
        if (!shares.some(({ role }) => role === 'owner'))
          throw new AccessError('conflict', 'Somebody has to own it. Make another person owner first.')
        after(() => this.#tell(board, { kind: 'shared', shares }))
      }),
    )
  }

  /** A copy of the board as it was after that change. Callers have checked access. */
  at(board: string, revision: number): Promise<File | Refusal> {
    return this.#open.at(board, revision)
  }
  /** Callers have checked access. */
  async read(board: string): Promise<{
    readonly reader: BoardReader
    readonly revision: number
    readonly snapshot: () => Uint8Array
  }> {
    const { file, revision } = await this.#open.get(board)
    return { reader: file.reader, revision, snapshot: () => file.save() }
  }
  /** The board as it is, or as it was at an earlier revision. Callers have checked access. */
  async version(board: string, revision?: number): Promise<Awaited<ReturnType<Boards['read']>> | Refusal> {
    if (revision === undefined) return this.read(board)
    const old = await this.at(board, revision)
    return isRefusal(old) ? old : { reader: old.reader, revision, snapshot: () => old.save() }
  }
  /** The board for a job that waits for its turn. Until then nothing of it is kept, and access is asked for again. */
  atItsTurn(actor: Actor, board: string, version?: number) {
    const taken = {
      revision: 0,
      board: async (): Promise<Uint8Array | Refusal> => {
        const may = await this.access(actor, board)
        if (isRefusal(may)) return may
        const seen = await this.version(board, version)
        if (isRefusal(seen)) return seen
        taken.revision = seen.revision
        return seen.snapshot()
      },
    }
    return taken
  }
  changeAfter(board: string, revision: number): Promise<Change | undefined> {
    return changeAfter(this.#db, board, revision)
  }
  /** Without what each change did, which can be large. */
  history(board: string, part?: HistoryPart) {
    return historyOf(this.#db, board, part)
  }

  /** A change that a browser worked out on its own copy. */
  change(actor: Actor, board: string, sent: SentChange): Promise<Change | Refusal> {
    return this.#write(actor, board, sent, async ({ held, may, about, sql }) => {
      const since = await this.#since(sql, board, held, sent.baseRevision),
        members = this.crowd.known(board, about.shares),
        isOwn = (by: Past) => by.by === actor.person.id && by.session === sent.connection
      return (file) => {
        const me = { id: actor.person.id, name: actor.shownAs },
          no = signedByAnother(file.reader, sent.edits, me, may, members) ?? this.#roleFor(sent.edits, may)
        if (no !== undefined) return no
        const done = file.accept(sent.edits, settle(), this.#guard(file, since, isOwn))
        return 'refusal' in done ? this.#inTheMeantime(done.refusal, since, isOwn) : done
      }
    })
  }
  /** Says who was first. The person may have made this change hours ago, without a connection. */
  #inTheMeantime(refusal: Refusal, since: readonly Past[], own: (change: Past) => boolean): Refusal {
    if (refusal.refused !== 'changed_since' && refusal.refused !== 'deleted') return refusal
    const names = new Set(since.filter((change) => !own(change)).map((change) => change.byName))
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
  ): Promise<Change | Refusal> {
    const asked = digest(wanted)
    return this.#write(
      actor,
      board,
      { changeId, says, connection: 'agent', asked },
      async ({ held, may, about, sql }) => {
        const no = this.#roleFor(edits, may)
        if (no !== undefined) return no
        const { revision, weight } = held
        if (baseRevision > revision)
          return refuse(
            'invalid',
            `This board is at revision ${revision}. Use the revision that read_board gives for it`,
          )
        const since = await this.#since(sql, board, held, baseRevision),
          members = this.crowd.known(board, about.shares)
        return (file) => {
          let placed = 0,
            count = file.reader.frames.size
          const context: Context = {
            ids: { next: () => newId('') },
            author: actor.person.id,
            authorName: actor.shownAs,
            isOwner: may === 'owner',
            members,
            now: new Date().toISOString(),
            upload: (id) => {
              const picture = this.#uploads(actor.person.id, id)
              placed += picture?.length ?? 0
              return picture
            },
          }
          const { allow } = this.#guard(file, since, () => false)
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
        }
      },
    )
  }
  /** Edits that the server worked out, so they may name anybody. They are saved with all else in this turn. */
  put(
    turn: OpenTurn,
    { changeId, says, edits }: Pick<SentChange, 'changeId' | 'says' | 'edits'>,
  ): Promise<Change | Refusal> {
    return this.#writeIn(
      turn,
      { changeId, says, connection: 'server' },
      async ({ may }) => this.#roleFor(edits, may) ?? ((file) => file.accept(edits, settle(), {}, 'undo')),
    )
  }
  undo(actor: Actor, board: string, sent: SentUndo): Promise<Change | Refusal> {
    return this.#write(actor, board, { ...sent, says: 'Undo', undoes: [sent.undoes] }, async ({ held, may, sql }) => {
      const change = await changeWith(sql, board, sent.undoes)
      if (change === undefined)
        return refuse('deleted', 'There is no such change. board_history has the IDs of all of them')
      if (change.by !== actor.person.id)
        return refuse('not_allowed', `${change.byName} made this change. You can undo your own`)
      const later = await this.#since(sql, board, held, change.revision)
      if (later.some((one) => one.undoes.includes(change.id)))
        return refuse('changed_since', 'This change is undone already')
      const no = this.#roleFor(change.recorded.edits, may)
      if (no !== undefined) return no
      return (file) => {
        const guard = this.#guard(file, later, (by) => by.by === actor.person.id),
          undone = file.accept(change.recorded.undo, settle(), guard, 'undo')
        return 'refusal' in undone && undone.refusal.refused === 'changed_since'
          ? refuse('changed_since', 'You or somebody else changed this afterwards, so it can no longer be undone')
          : undone
      }
    })
  }
  /** Puts the board back as it was, as one new change that can be undone. `latest` is the newest revision the actor saw. */
  async restore(
    actor: Actor,
    board: string,
    { revision, changeId, latest }: { revision: number; changeId: string; latest?: number | undefined },
  ): Promise<Change | Refusal> {
    const may = await this.access(actor, board, 'commenter')
    if (isRefusal(may)) return may
    // It can take a while, and what was once saved stays the same.
    const old = await this.at(board, revision)
    const said = { changeId, connection: 'restore', says: `Restore version ${revision}` }
    return this.#write(actor, board, said, async ({ held, may }) => {
      if (!atLeast(may, 'editor')) return refuse('not_allowed', 'Only editors can restore an earlier version')
      if (latest !== undefined && latest !== held.revision)
        return refuse('changed_since', 'The board has changed in the meantime. Look at it again first')
      if (isRefusal(old)) return old
      return (file) => {
        const step = boardSwap(file.reader, old.reader)
        return step === undefined
          ? refuse('invalid', 'The board is at this version already')
          : file.accept([step], settle(), {}, 'undo')
      }
    })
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
  /** What was changed after that revision. Whoever works on the board as it is needs no look at the database. */
  async #since(sql: Sql, board: string, { revision }: Held, base: number): Promise<readonly Past[]> {
    return base >= revision ? [] : changesSince(sql, board, base)
  }
  /** Refuses what meets a change that this author had not seen yet. */
  #guard(file: File, since: readonly Past[], own: (change: Past) => boolean): Guard {
    const others = lasting(since).filter((change) => !own(change))
    return {
      allow: (touches) => {
        const met = others.find((change) => file.clashes(touches, change.recorded.touched))
        return met === undefined ? undefined : overtaken(met.byName)
      },
    }
  }
  /** What became of this very request if it was sent before, for whoever has to do much before they can write. */
  async sentBefore(
    actor: Actor,
    board: string,
    { changeId, says, asked }: { changeId: string; says: string; asked: unknown },
  ): Promise<Change | Refusal | undefined> {
    const may = await this.access(actor, board, 'commenter')
    return isRefusal(may) ? may : this.#earlier(this.#db, actor, board, { changeId, says, asked: digest(asked) })
  }
  async #earlier(
    sql: Sql,
    actor: Actor,
    board: string,
    { changeId, says, undoes = [], asked }: Omit<Said, 'connection'>,
  ): Promise<Change | Refusal | undefined> {
    const before = await changeSentAs(sql, board, actor.person.id, changeId)
    if (before === undefined) return undefined
    const { change, agent, asked: then = asked } = before
    if (agent !== null && agent !== connectionOf(actor))
      return refuse('invalid', 'Use a new changeId for this connection')
    return change.says === says && change.undoes.join() === undoes.join() && then === asked
      ? change
      : refuse('invalid', 'This changeId was used for something else. Give each change an ID of its own')
  }
  #write(
    actor: Actor,
    board: string,
    said: Said,
    prepare: (turn: OpenTurn) => Promise<Make | Refusal>,
  ): Promise<Change | Refusal> {
    return this.open(actor, board, 'commenter', (turn) => this.#writeIn(turn, said, prepare))
  }
  async #writeIn(
    turn: OpenTurn,
    { changeId, connection, says, undoes = [], asked }: Said,
    prepare: (turn: OpenTurn) => Promise<Make | Refusal>,
  ): Promise<Change | Refusal> {
    const { actor, board, sql, held, after } = turn,
      before = await this.#earlier(sql, actor, board, { changeId, says, undoes, asked })
    if (before !== undefined) return before
    const make = await prepare(turn)
    if (isRefusal(make)) return make
    const recorded = this.#open.try(held, make, (reader) => this.#tooMuch(reader, held.weight))
    if (isRefusal(recorded)) return recorded
    const revision = held.revision + 1,
      at = new Date().toISOString(),
      by = actor.person.id
    const change = mustBe(Change, {
      ...{ id: newId('h_'), revision, changeId, by, byName: actor.shownAs, via: actor.via, session: connection },
      ...{ at, undoes, says, recorded },
    })
    const saved = inParts({ ...change, asked })
    await sql.run(
      `INSERT INTO changes (board, revision, id, change_id, by, by_name, via, about, forward, backward)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [board, revision, change.id, changeId, by, saved.by_name, saved.via, saved.about, saved.forward, saved.backward],
    )
    await sql.run(
      'INSERT INTO board_outcomes (board, revision, connection, trace, via, at) VALUES ($1, $2, $3, $4, $5, $6)',
      [board, revision, connectionOf(actor), actor.via === 'agent' ? actor.trace : null, actor.via, at],
    )
    await sql.run('UPDATE boards SET revision = $1, updated = $2 WHERE id = $3', [revision, at, board])
    after(() => {
      this.#open.take(board, held, change)
      this.#tell(board, { kind: 'changed', change })
    })
    return change
  }
}
