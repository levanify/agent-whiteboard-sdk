import {
  type Attempt,
  type Board,
  type BoardReader,
  board as boardType,
  Change,
  type FileHost,
  type FileView,
  LiveEvent,
  LocalCopy,
  type Lost,
  type Member,
  type PrivateRound,
  type RawEdit,
  type Role,
  refuse,
  roles,
  type SentChange,
  type StoredEdit,
  type Waiting,
} from '@agent-whiteboard/engine'
import { z } from 'zod'
import { addToCopy, forgetCopies, keepCopy, readCopy } from './board-copies.ts'
import { type Keep, keptInBrowser } from './browser-rows.ts'
import { wordsWritten } from './cells-lost.ts'
import { nameIn, phrase } from './language/phrase.ts'
import { reasonOf } from './language/refusals.ts'
import { lateInWords, Outbox, sendLateChanges, undoOf } from './outbox.ts'
import type { NoteStep, OwnNote } from './private-writing.ts'
import { type Say, Together } from './together.ts'

const opened = z.object({ title: z.string(), role: z.enum(roles), revision: z.number(), snapshot: z.string() })
const signedIn = z.object({ person: z.object({ id: z.string(), name: z.string() }).nullable() })
const saved = z.object({ change: Change })
const refused = z.object({ refused: z.string(), message: z.string() })
const seenIds = z.object({ ids: z.array(z.string()) })
type Me = NonNullable<z.output<typeof signedIn>['person']>
type Answer = { readonly change: Change } | { readonly refusal: { readonly refused: string; readonly message: string } }

const mention = z.looseObject({ mentions: z.array(z.object({ id: z.string() })) })
const mentionedIn = ({ recorded }: Change): readonly string[] =>
  recorded.edits.flatMap((edit) => mention.safeParse(edit.recorded).data?.mentions.map(({ id }) => id) ?? [])
const isChange = (news: unknown) => z.looseObject({ kind: z.literal('changed') }).safeParse(news).success
const newId = (): string => crypto.randomUUID().replaceAll('-', '')
const pause = (milliseconds: number) => new Promise<void>((done) => setTimeout(done, milliseconds))

const notesIn = (left: Start['left']) =>
  left.flatMap((one) => (one.kind === 'note' ? [{ ...one, note: one.note ?? undefined }] : []))
class NoConnection extends Error {}
class NotThere extends Error {}
async function get<T extends z.ZodType>(address: string, shape: T): Promise<z.output<T>> {
  const response = await fetch(address).catch(() => undefined)
  // What stands before a server that is down answers for it.
  if (response === undefined || (response.status > 501 && response.status < 505))
    throw new NoConnection(phrase('There is no connection to the server, and this browser has no copy of this board'))
  const body: unknown = await response.json().catch(() => undefined)
  if (response.ok) return shape.parse(body)
  const refusal = refused.safeParse(body).data,
    message = refusal === undefined ? phrase('The board could not be opened') : reasonOf(refusal)
  throw response.status === 404 || response.status === 403 ? new NotThere(message) : new Error(message)
}

function fileOf({ snapshot, revision }: z.output<typeof opened>): LocalCopy<BoardReader, Board> {
  try {
    return new LocalCopy(boardType, new TextEncoder().encode(snapshot), revision)
  } catch (error) {
    // The server can read it, so it holds something that came after this page.
    throw new Error(phrase('The whiteboard was updated. Load this page again to open this board'), { cause: error })
  }
}

/** What this person did here, in order. Changes are undone by the server, and what is private only here. */
type Done = { readonly turn: number } & ({ readonly change: string } | { readonly notes: NoteStep })
/** What can be done again. Something taken back before the server had it is only here. */
type Undone = Done | { readonly turn: number; readonly edits: readonly StoredEdit[]; readonly says: string }
interface Start {
  readonly title: string
  readonly role: Role
  readonly file: LocalCopy<BoardReader, Board>
  readonly address: string
  readonly id: string
  readonly me: Me
  readonly keep: Keep
  readonly outbox: Outbox
  readonly left: Awaited<ReturnType<Outbox['adopt']>>
  readonly news: readonly string[]
  /** Set if there is no connection. */
  readonly copy:
    | { readonly at: string; readonly round: PrivateRound | null; readonly changes: readonly Change[] }
    | undefined
}

/**
 * A board that lives on a server. Edits show at once and are sent one after another in the background.
 * Changes of others arrive over one open line.
 */
export class LiveBoard implements FileHost<BoardReader> {
  readonly #address: string
  readonly #id: string
  readonly #me: Me
  readonly #copy: LocalCopy<BoardReader, Board>
  readonly #connection: string
  readonly #keep: Keep
  readonly #outbox: Outbox
  readonly #listeners = new Set<() => void>()
  readonly #early = new Map<number, Change>()
  readonly #pictures = new Map<string, Uint8Array>()
  #done: readonly Done[] = []
  #undone: readonly Undone[] = []
  /** Taken back here, while the server may have it. It is sent once more and then undone, which is right either way. */
  readonly #withdrawn = new Map<string, SentChange>()
  /** Those of them that are not shown when they arrive, but only together with their undo. */
  readonly #unseen = new Set<string>()
  /** The server may have these: they were sent, and no answer came. */
  readonly #tried = new Set<string>()
  /** The undo or redo that the server is asked for. */
  #asking: Promise<void> | undefined
  #stepNotice: string | undefined
  /** Lets go of whoever waits for the server once the connection is lost. */
  #break = Promise.withResolvers<void>()
  /** The same for whoever waits for the connection. */
  #back = Promise.withResolvers<void>()
  /** When each change was made that the server has not saved yet. */
  readonly #turns = new Map<string, number>()
  #turn = 0
  #title: string
  #role: Role
  #members: readonly Member[] = []
  /** The comments and replies this person has seen. Undefined until the server has said it. */
  #seen: ReadonlySet<string> | undefined
  /** Those that the server may not know of yet. */
  readonly #justSeen = new Set<string>()
  #notices: FileView<BoardReader>['notices'] = []
  #connected = true
  #asOf: string | undefined
  #closed: FileView<BoardReader>['closed']
  #line: EventSource | undefined
  #retry: ReturnType<typeof setTimeout> | undefined
  #lateNotes: ReturnType<typeof setTimeout> | undefined
  #sending: Promise<void> | undefined
  #steps: Promise<void> = Promise.resolve()
  /** How many undos the server has not answered yet. A redo pressed meanwhile waits for them. */
  #undoing = 0
  /** The undos that wait. Each keeps the turn of the first change that was made after it was pressed. */
  readonly #pressed = new Set<{ before: number }>()
  #goTo: FileView<BoardReader>['goTo']
  #view: FileView<BoardReader>

  private constructor({ address, id, me, keep, outbox, left, news, copy, title, role, file }: Start) {
    this.#address = address
    this.#keep = keep
    this.#outbox = outbox
    this.#connection = outbox.connection
    for (const message of news) this.#say(message)
    this.#id = id
    this.#me = me
    this.#title = title
    this.#role = role
    this.#copy = file
    for (const change of copy?.changes ?? []) this.#copy.take(change)
    this.#connected = copy === undefined
    if (!this.#connected) this.#break.resolve()
    this.#asOf = copy?.at
    this.#takeUp(left)
    this.#view = this.#look()
    outbox.changed = () => this.#tell()
    const { privately } = this.together
    privately.keeper = {
      keep: (round, note, words) => outbox.addNote(round, note, words ?? null),
      saved: (note) => outbox.remove(note),
      did: (notes) => {
        this.#done = [...this.#done, { turn: ++this.#turn, notes }]
        this.#undone = []
        this.#tell()
      },
      over: () => {
        this.#done = this.#done.filter((one) => 'change' in one)
        this.#undone = this.#undone.filter((one) => !('notes' in one))
        this.#tell()
      },
    }
    privately.resume(copy?.round ?? null, notesIn(left))
    this.together.subscribe(this.#finishNotes)
    this.#listen()
  }
  /**
   * `server` is the address of the whiteboard server, or empty for the one that served this page. Without a connection
   * the board opens as it was when this browser last had one.
   */
  static async open(id: string, server = '', keep = keptInBrowser): Promise<LiveBoard> {
    const address = `${server}/api/boards/${encodeURIComponent(id)}`
    const news = lateInWords({ ...(await sendLateChanges(id, server, keep)), left: 0 })
    const [me, board, copy] = await Promise.all([get(`${server}/api/me`, signedIn), get(address, opened)]).then(
      ([{ person }, board]) => [person, board, undefined] as const,
      async (error: unknown) => {
        const copy = error instanceof NoConnection ? await readCopy(keep, address) : undefined
        if (copy !== undefined) return [copy.person, copy, copy] as const
        if (error instanceof NotThere) await forgetCopies(keep, (one) => one.address === address)
        throw new Error([error instanceof Error ? error.message : String(error), ...news].join('. '))
      },
    )
    if (me === null) throw new Error(phrase('Sign in first'))
    if (copy === undefined)
      keepCopy(keep, { ...board, address, person: me, at: new Date().toISOString(), round: null }).catch(
        () => undefined,
      )
    const file = fileOf(board)
    const outbox = new Outbox(address, me.id, newId(), keep)
    return new LiveBoard({ ...board, file, address, id, me, keep, outbox, left: await outbox.adopt(), news, copy })
  }
  /** Goes on with changes that an earlier page could not send. */
  #takeUp(left: Start['left']): void {
    for (const one of left) {
      if (one.kind !== 'change' || this.#copy.waiting.some(({ changeId }) => changeId === one.sent.changeId)) continue
      this.#tried.add(one.sent.changeId)
      if (one.undone === true) {
        this.#turns.set(one.sent.changeId, ++this.#turn)
        this.#withdraw({ ...one.sent, connection: this.#connection })
        continue
      }
      const { edits, changeId, says, baseRevision } = one.sent,
        done = this.#copy.again(edits, changeId, says, baseRevision)
      if ('refusal' in done) {
        this.#outbox.remove(changeId)
        this.#say(
          phrase('“{says}”, made without a connection, was not saved. {message}', {
            says: nameIn(says),
            message: reasonOf(done.refusal),
          }),
        )
      } else this.#turns.set(changeId, ++this.#turn)
    }
    if (this.#copy.waiting.length + this.#withdrawn.size > 0) this.#send()
  }
  /** Another window of this person may have been closed before it could send all. */
  async #adopt(): Promise<void> {
    const left = await this.#outbox.adopt()
    this.#takeUp(left)
    this.together.privately.takeUp(notesIn(left))
    if (left.length > 0) this.#tell()
  }
  #remember(news: Parameters<typeof addToCopy>[3], change?: Change): void {
    addToCopy(this.#keep, this.#address, this.#me.id, news, change).catch(() => undefined)
  }
  readonly close = (): void => {
    if (this.#closed === undefined && this.#connected) this.#remember({ at: new Date().toISOString() })
    this.#closed ??= 'signed_out'
    clearTimeout(this.#retry)
    clearTimeout(this.#lateNotes)
    this.#line?.close()
    this.together.close()
    this.#outbox.close()
    this.#listeners.clear()
  }
  /** Whether changes that the server does not have yet would survive if the page closed now. */
  get isSafe(): boolean {
    return this.#outbox.isSafe
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }
  readonly view = (): FileView<BoardReader> => this.#view
  #look(): FileView<BoardReader> {
    const waiting = this.#copy.waiting.length
    return {
      id: this.#id,
      reader: this.#copy.reader,
      version: this.#copy.version,
      revision: this.#copy.revision,
      title: this.#title,
      role: this.#role,
      me: this.#me,
      members: this.#members,
      seen: this.#seen,
      waiting,
      connected: this.#connected,
      asOf: this.#asOf,
      closed: this.#closed,
      canUndo: this.#done.length + waiting > 0,
      canRedo: this.#undone.length + this.#undoing > 0,
      notices: this.#notices,
      goTo: this.#goTo,
    }
  }
  #tell(): void {
    this.#view = this.#look()
    for (const listener of this.#listeners) listener()
  }
  #say(message: string): void {
    this.#notices = [...this.#notices.slice(-99), { id: newId(), message }]
  }
  /** What becomes of an undo that waits is one notice, and the newest takes the place of the one before. */
  #sayOfStep(message: string): void {
    this.#notices = this.#notices.filter(({ id }) => id !== this.#stepNotice)
    this.#say(message)
    this.#stepNotice = this.#notices.at(-1)?.id
  }
  readonly forget = (notice: string): void => {
    this.#notices = this.#notices.filter(({ id }) => id !== notice)
    this.#tell()
  }
  /** Shows a frame or connector in the middle of the editor. */
  readonly goTo = (place: string): void => {
    this.#goTo = { place, turn: (this.#goTo?.turn ?? 0) + 1 }
    this.#tell()
  }

  readonly edit = (edits: readonly RawEdit[], says: string, since?: number): Attempt | undefined => {
    if (this.#closed !== undefined)
      return { refusal: refuse('not_allowed', 'This board is no longer open here'), index: 0 }
    const used: string[] = []
    const done = this.#copy.edit(
      edits,
      {
        ids: { next: newId },
        author: this.#me.id,
        authorName: this.#me.name,
        isOwner: this.#role === 'owner',
        members: this.#members,
        now: new Date().toISOString(),
        upload: (id) => {
          used.push(id)
          return this.#pictures.get(id)
        },
      },
      newId(),
      says,
      since,
    )
    if ('refusal' in done) return done
    this.#outbox.add(this.#sent(done))
    // The edit holds them now.
    for (const id of used) this.#pictures.delete(id)
    this.#turns.set(done.changeId, ++this.#turn)
    for (const undo of this.#pressed) undo.before = Math.min(undo.before, this.#turn)
    this.#undone = []
    this.#tell()
    this.#send()
    return undefined
  }
  #sent({ changeId, base, says, recorded }: Waiting): SentChange {
    return { changeId, baseRevision: base, connection: this.#connection, says, edits: recorded.edits }
  }
  /** Somebody else may have signed in to this browser since. The server then does not take this for theirs. */
  #asMe(what: string): string {
    return `${this.#address}${what === '' ? '' : `/${what}`}?as=${encodeURIComponent(this.#me.id)}`
  }
  #send(): void {
    this.#sending ??= this.#sendAll().finally(() => {
      this.#sending = undefined
    })
  }
  /** What was made first of all that the server has to hear. */
  #next(): SentChange | undefined {
    const turnOf = ({ changeId }: { readonly changeId: string }) => this.#turns.get(changeId) ?? 0,
      [waiting] = this.#copy.waiting,
      [withdrawn] = [...this.#withdrawn.values()].toSorted((a, b) => turnOf(a) - turnOf(b))
    if (waiting === undefined) return withdrawn
    return withdrawn !== undefined && turnOf(withdrawn) < turnOf(waiting) ? withdrawn : this.#sent(waiting)
  }
  /** Until the server says anything at all. What was not sent before then can still be taken back unheard. */
  async #reach(): Promise<void> {
    for (let wait = 500; !this.#connected && this.#closed === undefined; wait = Math.min(wait * 2, 15_000)) {
      const response = await fetch(this.#asMe('members')).catch(() => undefined)
      if (response !== undefined && response.status < 500) return
      await Promise.race([pause(wait), this.#back.promise])
    }
  }
  async #sendAll(): Promise<void> {
    for (let next = this.#next(); next !== undefined; next = this.#next()) {
      if (!this.#connected && !this.#tried.has(next.changeId)) {
        await this.#reach()
        next = this.#next()
        if (next === undefined || this.#closed !== undefined) return
      }
      const { changeId } = next
      this.#tried.add(changeId)
      const answer = await this.#ask('changes', next)
      if (answer === undefined) return
      const waiting = this.#copy.waiting.find((one) => one.changeId === changeId)
      if (this.#withdrawn.has(changeId)) await this.#undoUnseen(next, answer)
      else if ('refusal' in answer) {
        if (waiting !== undefined) this.#lose(this.#copy.refused(waiting.turn, answer.refusal))
      } else {
        this.#isSaved(answer.change)
        this.#receive(answer.change)
        if (answer.change.revision <= this.#copy.revision && waiting !== undefined && this.#waits(changeId))
          this.#lose(this.#copy.drop(waiting.turn))
        // Others may have changed the board first, and those changes are still on their way.
        while (this.#waits(changeId)) {
          if (this.#closed !== undefined) return
          await pause(30)
        }
      }
      this.#tried.delete(changeId)
      this.#tell()
    }
  }
  /** The answer says so, or the change itself, whichever comes first. */
  #isSaved({ id, changeId }: Change): void {
    const turn = this.#turns.get(changeId)
    if (turn === undefined) return
    this.#outbox.remove(changeId)
    this.#turns.delete(changeId)
    this.#done = [...this.#done, { turn, change: id }].toSorted((a, b) => a.turn - b.turn)
  }
  #waits(changeId: string): boolean {
    return this.#copy.waiting.some((one) => one.changeId === changeId)
  }
  #withdraw(sent: SentChange): void {
    this.#withdrawn.set(sent.changeId, sent)
    this.#unseen.add(sent.changeId)
  }
  /** The server has an answer about something that was taken back here meanwhile. */
  async #undoUnseen(sent: SentChange, answer: Answer): Promise<void> {
    const { changeId } = sent
    // What it refuses was never on the board.
    if ('change' in answer) {
      const undone = await this.#ask('undo', undoOf(sent, answer.change.id))
      if (undone === undefined) return
      if ('refusal' in undone) {
        this.#unseen.delete(changeId)
        this.#say(
          phrase('“{says}” is still on the board. {message}', {
            says: nameIn(sent.says),
            message: reasonOf(undone.refusal),
          }),
        )
      }
      this.#receive(answer.change)
      if ('change' in undone) this.#receive(undone.change)
    }
    this.#withdrawn.delete(changeId)
    this.#turns.delete(changeId)
    this.#outbox.remove(changeId)
  }
  /** Asks until there is an answer. The server does a change once, however often it is sent. */
  async #ask(what: 'changes' | 'undo', body: unknown): Promise<Answer | undefined> {
    for (let wait = 500; this.#closed === undefined; wait = Math.min(wait * 2, 15_000)) {
      const response = await fetch(this.#asMe(what), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).catch(() => undefined)
      const answer: unknown = await response?.json().catch(() => undefined)
      if (response?.ok === true && answer !== undefined) {
        // What failed may have been this request alone, while the line stayed open.
        if (!this.#connected && this.#line?.readyState === EventSource.OPEN) this.#online()
        return saved.parse(answer)
      }
      if (response?.status === 401) this.#end('signed_out')
      else if (response !== undefined && response.status < 500 && response.status !== 429) {
        const refusal = refused.safeParse(answer).data ?? {
          refused: 'invalid',
          message: 'The server refused this change',
        }
        return { refusal }
      }
      this.#offline()
      await Promise.race([pause(wait), this.#back.promise])
    }
    return undefined
  }
  /** Says what could not be done any more. The reasons of a refusal are worded for agents, so `byName` comes first. */
  #lose(lost: readonly Lost[], byName?: string): void {
    for (const { changeId, says: name, reason, message, edits } of lost) {
      this.#outbox.remove(changeId)
      this.#turns.delete(changeId)
      this.#tried.delete(changeId)
      const words = wordsWritten(edits),
        says = nameIn(name)
      const back =
        byName === undefined
          ? phrase('“{says}” was taken back. {message}', { says, message: reasonOf({ refused: reason, message }) })
          : phrase('“{says}” was taken back, because {byName} changed the same thing in the meantime', { says, byName })
      this.#say(words === undefined ? back : phrase('{back}. You wrote: “{words}”', { back, words }))
    }
  }
  #receive(change: Change): void {
    if (change.revision <= this.#copy.revision) return
    const isMine = change.by === this.#me.id && change.via === 'web'
    if (!isMine && change.undoes.length === 0 && mentionedIn(change).includes(this.#me.id))
      this.#say(phrase('{byName} mentioned you in a comment.', { byName: change.byName }))
    this.#early.set(change.revision, change)
    for (let news = this.#ready(); news.length > 0; news = this.#ready()) {
      const [first] = news
      let lost: readonly Lost[]
      try {
        lost = this.#copy.take(...news)
      } catch (error) {
        console.error(error)
        this.#end('newer')
        return
      }
      this.#lose(lost, news.length === 1 ? first?.byName : undefined)
      for (const next of news) {
        this.#early.delete(next.revision)
        if (!this.#unseen.delete(next.changeId)) this.#isSaved(next)
        this.#remember({ at: new Date().toISOString() }, next)
        // The server made this one for them: the reveal of private notes. They can undo it like any other.
        if (next.by === this.#me.id && next.via === 'web' && next.session === 'server') {
          this.#done = [...this.#done, { turn: ++this.#turn, change: next.id }]
          this.#undone = []
        }
      }
    }
  }
  /** The next change, or one that was taken back here with all up to its undo. Nothing if some of it is not here yet. */
  #ready(): readonly Change[] {
    const next = this.#early.get(this.#copy.revision + 1)
    if (next === undefined) return []
    const last = this.#unseen.has(next.changeId)
      ? [...this.#early.values()].find(({ undoes }) => undoes.includes(next.id))?.revision
      : next.revision
    if (last === undefined) return []
    const all = Array.from({ length: last - next.revision + 1 }, (_, at) => this.#early.get(next.revision + at))
    return all.every((one) => one !== undefined) ? all : []
  }
  /**
   * Whoever was still writing a private note when all was revealed goes on with it. The end of it is a change like any
   * other to the note that is on the board now, or a new note if the server never had it.
   */
  readonly #finishNotes = (isLast = false): void => {
    const { privately } = this.together
    if (!privately.hasLate) return
    const { frames }: { readonly frames: ReadonlyMap<string, { readonly label: string }> } = this.#copy.reader
    for (const { id, note } of privately.takeLate((id) => isLast || frames.has(id))) {
      const failure = this.#finish(id, note, frames.get(id)?.label)
      if (failure !== undefined) this.#say(reasonOf(failure.refusal))
      this.#outbox.remove(id)
    }
    clearTimeout(this.#lateNotes)
    // The change that reveals them may still be on its way.
    if (privately.hasLate) this.#lateNotes = setTimeout(() => this.#finishNotes(true), 3_000)
  }
  #finish(id: string, note: OwnNote | undefined, label: string | undefined): Attempt | undefined {
    if (note === undefined)
      return label === undefined ? undefined : this.edit([{ edit: 'deleteFrame', id }], 'Delete note')
    if (label === undefined) {
      const { x, y, words } = note
      return this.edit([{ edit: 'insertNotes', notes: [words], x, y }], 'Add note')
    }
    return label === note.words
      ? undefined
      : this.edit([{ edit: 'renameFrame', id, label: note.words }], 'Write on a frame')
  }

  /** Something that this person did to the board outside the editor, such as going back to a version. Undo knows it now. */
  readonly adopt = (change: string): void => {
    this.#done = [...this.#done, { turn: ++this.#turn, change }]
    this.#undone = []
    this.#tell()
  }
  /** The last change of this person, or the one with this ID. */
  readonly undo = (change?: string): Promise<void> => {
    const pressed = { before: Number.POSITIVE_INFINITY }
    this.#undoing++
    this.#pressed.add(pressed)
    this.#tell()
    return this.#step('undo', change, pressed).finally(() => {
      this.#undoing--
      this.#pressed.delete(pressed)
      this.#tell()
    })
  }
  readonly redo = (): Promise<void> => this.#step('redo')
  #step(way: 'undo' | 'redo', change?: string, pressed?: { readonly before: number }): Promise<void> {
    this.#steps = this.#steps.then(() => this.#takeStep(way, change, pressed))
    return this.#steps
  }
  async #takeStep(way: 'undo' | 'redo', change?: string, pressed?: { readonly before: number }): Promise<void> {
    const isMeant = (turn: number) => turn < (pressed?.before ?? Number.POSITIVE_INFINITY),
      newest = (): Undone | undefined =>
        change === undefined
          ? way === 'undo'
            ? this.#done.findLast(({ turn }) => isMeant(turn))
            : this.#undone.at(-1)
          : this.#done.find((one) => 'change' in one && one.change === change),
      waiting = () =>
        way === 'undo' && change === undefined
          ? this.#copy.waiting.findLast(({ changeId }) => isMeant(this.#turns.get(changeId) ?? 0))
          : undefined,
      isWaitingNewer = () => {
        const mine = waiting()
        return mine !== undefined && (this.#turns.get(mine.changeId) ?? 0) > (newest()?.turn ?? 0)
      },
      first = newest()
    // What is private needs no server, so it does not wait for one. Without a connection nothing does.
    if (first === undefined || !('notes' in first) || isWaitingNewer())
      await Promise.race([Promise.all([this.#sending, this.#asking]), this.#break.promise])
    const mine = waiting(),
      last = newest()
    if (mine !== undefined && isWaitingNewer()) return this.#takeBack(mine)
    if (last === undefined) return
    if ('edits' in last) return this.#doAgain(last.edits, last.says)
    if ('notes' in last) {
      const again = { turn: ++this.#turn, notes: last.notes }
      this.#done = way === 'undo' ? this.#done.slice(0, -1) : [...this.#done, again]
      this.#undone = way === 'undo' ? [...this.#undone, again] : this.#undone.slice(0, -1)
      this.together.privately[way](last.notes)
      this.#tell()
      return
    }
    if (this.#asking !== undefined)
      this.#sayOfStep(phrase('Nothing more happened. An undo or redo waits already for the connection'))
    else {
      let isLate = false
      const asking = this.#askFor(way, last, () => isLate).finally(() => {
        this.#asking = undefined
      })
      this.#asking = asking
      await Promise.race([asking, this.#break.promise])
      if (this.#asking !== asking) return
      isLate = true
      this.#sayOfStep(
        way === 'undo'
          ? phrase(
              'Your last change is saved already. It is undone when the connection is back, if this page stays open until then',
            )
          : phrase('This is done again when the connection is back, if this page stays open until then'),
      )
    }
    this.#tell()
  }
  /** What the server may not have is taken back here at once. */
  #takeBack(waiting: Waiting): void {
    const { changeId, turn, recorded, says } = waiting
    this.#lose(this.#copy.drop(turn))
    if (this.#tried.has(changeId)) {
      const sent = this.#sent(waiting)
      this.#withdraw(sent)
      this.#outbox.add(sent, true)
    } else {
      this.#outbox.remove(changeId)
      this.#turns.delete(changeId)
    }
    this.#undone = [...this.#undone, { turn: ++this.#turn, edits: recorded.edits, says }]
    this.#tell()
    this.#send()
  }
  /** It is a new change, because the first one is undone on the server if it ever came there. */
  #doAgain(edits: readonly StoredEdit[], says: string): void {
    this.#undone = this.#undone.slice(0, -1)
    const done = this.#copy.again(edits, newId(), says)
    if ('refusal' in done) this.#say(reasonOf(done.refusal))
    else {
      this.#outbox.add(this.#sent(done))
      this.#turns.set(done.changeId, ++this.#turn)
    }
    this.#tell()
    this.#send()
  }
  /** Redo undoes the undo, so both are changes like any other and everybody sees them. */
  async #askFor(way: 'undo' | 'redo', last: Extract<Done, { change: string }>, isLate: () => boolean): Promise<void> {
    const undone = this.#undone,
      answer = await this.#ask('undo', { changeId: newId(), connection: this.#connection, undoes: last.change })
    if (answer === undefined) return
    // Something can have been done while the server was asked. That can be undone, and leaves nothing to redo.
    const isLast = this.#undone === undone
    this.#done = this.#done.filter((one) => one !== last)
    this.#undone = this.#undone.filter((one) => one !== last)
    if ('refusal' in answer) this.#sayOfStep(reasonOf(answer.refusal))
    else {
      const again = { turn: ++this.#turn, change: answer.change.id }
      if (way === 'redo') this.#done = [...this.#done, again]
      else if (isLast) this.#undone = [...this.#undone, again]
      this.#receive(answer.change)
      if (isLate())
        this.#sayOfStep(
          way === 'undo' ? phrase('The undo that waited is done') : phrase('The redo that waited is done'),
        )
    }
    this.#tell()
  }

  readonly markSeen = (comments: readonly string[]): void => {
    for (const id of comments) this.#justSeen.add(id)
    this.#seen = new Set([...(this.#seen ?? []), ...comments])
    this.#tell()
    void this.#askSeen()
  }
  /** Says what was seen here, and hears what was seen in other windows. Without a connection it waits for the next one. */
  async #askSeen(): Promise<void> {
    const ids = [...this.#justSeen]
    const response = await fetch(this.#asMe('seen-comments'), {
      ...(ids.length === 0
        ? {}
        : { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) }),
    }).catch(() => undefined)
    const answer = response?.ok === true ? seenIds.safeParse(await response.json().catch(() => undefined)) : undefined
    if (answer?.success !== true || this.#closed !== undefined) return
    for (const id of ids) this.#justSeen.delete(id)
    this.#seen = new Set([...answer.data.ids, ...ids, ...this.#justSeen])
    this.#tell()
  }
  readonly #request: Say = async (method, path, body) => {
    if (this.#closed !== undefined) return 'This board is no longer open here'
    const response = await fetch(this.#asMe(path), {
      method,
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    }).catch(() => undefined)
    if (response === undefined) return phrase('There is no connection to the server')
    if (response.ok) return undefined
    const refusal = refused.safeParse(await response.json().catch(() => undefined)).data
    return refusal === undefined ? phrase('Something went wrong') : reasonOf(refusal)
  }
  /** The other people on this board, and what they do together. */
  readonly together = new Together(this.#request)
  /** The picture stays here. The insertPicture edit carries it to the server. */
  readonly sendFile = async (file: { readonly bytes: () => Promise<Uint8Array> }): Promise<string> => {
    const id = newId()
    this.#pictures.set(id, await file.bytes())
    return id
  }

  #listen(): void {
    const line = new EventSource(`${this.#asMe('live')}&after=${this.#copy.revision}`)
    this.#line = line
    line.onopen = () => this.#online()
    line.onmessage = ({ data }) => {
      const news: unknown = JSON.parse(String(data)),
        event = LiveEvent.safeParse(news).data
      if (event === undefined) {
        // A newer server may tell more than this page knows of. Only a change must not be missed.
        if (isChange(news)) this.#end('newer')
        return
      }
      this.together.hear(event)
      if (event.kind === 'meeting') this.#remember({ round: event.meeting.round })
      if (event.kind === 'changed' || event.kind === 'members' || event.kind === 'board' || event.kind === 'closed') {
        this.#hear(event)
        this.#tell()
      }
    }
    line.onerror = () => {
      this.#offline()
      // The browser tries again by itself, but not after an answer such as 401 or 502.
      if (line.readyState !== EventSource.CLOSED || this.#closed !== undefined) return
      this.#retry = setTimeout(() => void this.#listenAgain(), 5_000)
    }
  }
  #online(): void {
    void this.#askSeen()
    if (!this.#connected) {
      this.#break = Promise.withResolvers()
      this.#back.resolve()
      void this.#adopt()
    }
    this.#connected = true
    this.#asOf = undefined
    this.#remember({ at: new Date().toISOString() })
    this.#tell()
  }
  #offline(): void {
    if (this.#connected) {
      this.#connected = false
      this.#break.resolve()
      this.#back = Promise.withResolvers()
      this.#asOf = new Date().toISOString()
      this.#remember({ at: this.#asOf })
      this.together.alone()
    }
    this.#tell()
  }
  async #listenAgain(): Promise<void> {
    const response = await fetch(this.#asMe('')).catch(() => undefined)
    if (this.#closed !== undefined) return
    if (response?.status === 401) this.#end('signed_out')
    else if (response?.status === 404) this.#end('no_access')
    else this.#listen()
  }
  #hear(event: LiveEvent): void {
    if (event.kind === 'changed') {
      this.#receive(event.change)
      this.#finishNotes()
    }
    if (event.kind === 'members') this.#members = event.members
    if (event.kind === 'board') {
      this.#title = event.title
      this.#role = event.role
      this.#remember({ title: event.title, role: event.role })
    }
    if (event.kind === 'closed') this.#end(event.why)
  }
  #end(why: NonNullable<FileView<BoardReader>['closed']>): void {
    this.#closed = why
    // Whoever signed out or lost the board leaves nothing of it here.
    if (why === 'signed_out') void forgetCopies(this.#keep, ({ person }) => person.id === this.#me.id)
    if (why === 'no_access' || why === 'deleted')
      void forgetCopies(this.#keep, ({ address }) => address === this.#address)
    this.#line?.close()
    this.together.close()
    this.#outbox.close()
    this.#tell()
  }
}
