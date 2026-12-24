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
  type PersonHere,
  type RawEdit,
  type Role,
  refuse,
  roles,
} from '@agent-whiteboard/engine'
import { z } from 'zod'

const opened = z.object({ title: z.string(), role: z.enum(roles), revision: z.number(), snapshot: z.string() })
const signedIn = z.object({ person: z.object({ id: z.string(), name: z.string() }).nullable() })
const saved = z.object({ change: Change })
const refused = z.object({ refused: z.string(), message: z.string() })
type Me = NonNullable<z.output<typeof signedIn>['person']>
type Answer = { readonly change: Change } | { readonly refusal: { readonly refused: string; readonly message: string } }

const newId = (): string => crypto.randomUUID().replaceAll('-', '')
const pause = (milliseconds: number) => new Promise<void>((done) => setTimeout(done, milliseconds))

async function get<T extends z.ZodType>(address: string, shape: T): Promise<z.output<T>> {
  const response = await fetch(address)
  const body: unknown = await response.json()
  if (!response.ok) throw new Error(refused.safeParse(body).data?.message ?? 'The board could not be opened')
  return shape.parse(body)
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
  readonly #connection = newId()
  readonly #listeners = new Set<() => void>()
  readonly #early = new Map<number, Change>()
  readonly #pictures = new Map<string, Uint8Array>()
  #done: readonly string[] = []
  #undone: readonly string[] = []
  #title: string
  #role: Role
  #people: readonly PersonHere[] = []
  #notices: FileView<BoardReader>['notices'] = []
  #connected = true
  #closed: FileView<BoardReader>['closed']
  #line: EventSource | undefined
  #retry: ReturnType<typeof setTimeout> | undefined
  #sending: Promise<void> | undefined
  #steps: Promise<void> = Promise.resolve()
  #place: ReturnType<typeof setTimeout> | undefined
  #goTo: FileView<BoardReader>['goTo']
  #view: FileView<BoardReader>

  private constructor(
    address: string,
    id: string,
    me: Me,
    { title, role, revision, snapshot }: z.output<typeof opened>,
  ) {
    this.#address = address
    this.#id = id
    this.#me = me
    this.#title = title
    this.#role = role
    this.#copy = new LocalCopy(boardType, new TextEncoder().encode(snapshot), revision)
    this.#view = this.#look()
    this.#listen()
  }
  /** `server` is the address of the whiteboard server, or empty for the one that served this page. */
  static async open(id: string, server = ''): Promise<LiveBoard> {
    const address = `${server}/api/boards/${encodeURIComponent(id)}`
    const [{ person }, board] = await Promise.all([get(`${server}/api/me`, signedIn), get(address, opened)])
    if (person === null) throw new Error('Sign in first')
    return new LiveBoard(address, id, person, board)
  }
  readonly close = (): void => {
    this.#closed ??= 'signed_out'
    clearTimeout(this.#retry)
    clearTimeout(this.#place)
    this.#line?.close()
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
      people: this.#people,
      waiting,
      connected: this.#connected,
      closed: this.#closed,
      canUndo: this.#done.length + waiting > 0,
      canRedo: this.#undone.length > 0,
      notices: this.#notices,
      goTo: this.#goTo,
    }
  }
  #tell(): void {
    this.#view = this.#look()
    for (const listener of this.#listeners) listener()
  }
  #say(message: string): void {
    this.#notices = [...this.#notices.slice(-3), { id: newId(), message }]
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
    const done = this.#copy.edit(
      edits,
      {
        ids: { next: newId },
        author: this.#me.id,
        authorName: this.#me.name,
        isOwner: this.#role === 'owner',
        now: new Date().toISOString(),
        upload: (id) => this.#pictures.get(id),
      },
      newId(),
      says,
      since,
    )
    if ('refusal' in done) return done
    this.#undone = []
    this.#tell()
    this.#send()
    return undefined
  }
  #send(): void {
    this.#sending ??= this.#sendAll().finally(() => {
      this.#sending = undefined
    })
  }
  async #sendAll(): Promise<void> {
    for (let next = this.#copy.waiting[0]; next !== undefined; next = this.#copy.waiting[0]) {
      const { turn, changeId, base, says, recorded } = next
      const sent = { changeId, baseRevision: base, connection: this.#connection, says, edits: recorded.edits }
      const answer = await this.#ask('changes', sent)
      if (answer === undefined) return
      if ('refusal' in answer) this.#lose(this.#copy.refused(turn, answer.refusal))
      else {
        this.#done = [...this.#done, answer.change.id]
        this.#receive(answer.change)
        // Others may have changed the board first, and those changes are still on their way.
        while (this.#copy.waiting.some((one) => one.changeId === changeId)) {
          if (this.#closed !== undefined) return
          await pause(30)
        }
      }
      this.#tell()
    }
  }
  /** Asks until there is an answer. The server does a change once, however often it is sent. */
  async #ask(what: 'changes' | 'undo', body: unknown): Promise<Answer | undefined> {
    for (let wait = 500; this.#closed === undefined; wait = Math.min(wait * 2, 15_000)) {
      const response = await fetch(`${this.#address}/${what}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).catch(() => undefined)
      const answer: unknown = await response?.json().catch(() => undefined)
      if (response?.ok === true && answer !== undefined) return saved.parse(answer)
      if (response?.status === 401) this.#end('signed_out')
      else if (response !== undefined && response.status < 500 && response.status !== 429) {
        const refusal = refused.safeParse(answer).data ?? {
          refused: 'invalid',
          message: 'The server refused this change',
        }
        return { refusal }
      }
      this.#connected = false
      this.#tell()
      await pause(wait)
    }
    return undefined
  }
  #lose(lost: readonly Lost[]): void {
    for (const { says, message } of lost) this.#say(`“${says}” was taken back. ${message}`)
  }
  #receive(change: Change): void {
    if (change.revision <= this.#copy.revision) return
    this.#early.set(change.revision, change)
    for (;;) {
      const next = this.#early.get(this.#copy.revision + 1)
      if (next === undefined) return
      this.#early.delete(next.revision)
      this.#lose(this.#copy.take(next))
    }
  }

  readonly undo = (): Promise<void> => this.#step('undo')
  readonly redo = (): Promise<void> => this.#step('redo')
  /** Redo undoes the undo, so both are changes like any other and everybody sees them. */
  #step(way: 'undo' | 'redo'): Promise<void> {
    this.#steps = this.#steps.then(async () => {
      await this.#sending
      const from = way === 'undo' ? this.#done : this.#undone,
        undoes = from.at(-1)
      if (undoes === undefined) return
      const answer = await this.#ask('undo', { changeId: newId(), connection: this.#connection, undoes })
      if (answer === undefined) return
      const rest = from.filter((id) => id !== undoes)
      if (way === 'undo') this.#done = rest
      else this.#undone = rest
      if ('refusal' in answer) this.#say(answer.refusal.message)
      else {
        if (way === 'undo') this.#undone = [...this.#undone, answer.change.id]
        else this.#done = [...this.#done, answer.change.id]
        this.#receive(answer.change)
      }
      this.#tell()
    })
    return this.#steps
  }

  readonly here = (place: string): void => {
    clearTimeout(this.#place)
    this.#place = setTimeout(() => {
      void fetch(`${this.#address}/here`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ place }),
      }).catch(() => undefined)
    }, 150)
  }
  /** The picture stays here. The insertPicture edit carries it to the server. */
  readonly sendFile = async (file: { readonly bytes: () => Promise<Uint8Array> }): Promise<string> => {
    const id = newId()
    this.#pictures.set(id, await file.bytes())
    return id
  }

  #listen(): void {
    const line = new EventSource(`${this.#address}/live?after=${this.#copy.revision}`)
    this.#line = line
    line.onopen = () => {
      this.#connected = true
      this.#tell()
    }
    line.onmessage = ({ data }) => {
      this.#hear(LiveEvent.parse(JSON.parse(String(data))))
      this.#tell()
    }
    line.onerror = () => {
      this.#connected = false
      this.#tell()
      // The browser tries again by itself, but not after an answer such as 401 or 502.
      if (line.readyState !== EventSource.CLOSED || this.#closed !== undefined) return
      this.#retry = setTimeout(() => void this.#listenAgain(), 5_000)
    }
  }
  async #listenAgain(): Promise<void> {
    const response = await fetch(this.#address).catch(() => undefined)
    if (this.#closed !== undefined) return
    if (response?.status === 401) this.#end('signed_out')
    else if (response?.status === 404) this.#end('no_access')
    else this.#listen()
  }
  #hear(event: LiveEvent): void {
    if (event.kind === 'changed') this.#receive(event.change)
    if (event.kind === 'people') this.#people = event.people
    if (event.kind === 'board') {
      this.#title = event.title
      this.#role = event.role
    }
    if (event.kind === 'closed') this.#end(event.why)
  }
  #end(why: NonNullable<FileView<BoardReader>['closed']>): void {
    this.#closed = why
    this.#line?.close()
    this.#tell()
  }
}
