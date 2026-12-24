import {
  type Attempt,
  type Board,
  type BoardReader,
  board as boardType,
  type FileHost,
  type FileView,
  OpenArtifact,
  type RawEdit,
  type Recorded,
} from '@agent-whiteboard/engine'

const newId = (): string => crypto.randomUUID().replaceAll('-', '')

/** A board without a server, for a page that keeps the bytes itself. Listen with subscribe and store save(). */
export class MemoryBoard implements FileHost<BoardReader> {
  readonly #file: OpenArtifact<BoardReader, Board>
  readonly #me = { id: 'u_me', name: 'Me' }
  readonly #listeners = new Set<() => void>()
  readonly #pictures = new Map<string, Uint8Array>()
  #done: readonly Recorded[] = []
  #undone: readonly Recorded[] = []
  #view: FileView<BoardReader>
  constructor(saved: Uint8Array = boardType.empty('Board')) {
    this.#file = new OpenArtifact(boardType, saved)
    this.#view = this.#look(0)
  }
  readonly save = (): Uint8Array => this.#file.save()
  readonly view = (): FileView<BoardReader> => this.#view
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }
  #look(revision: number): FileView<BoardReader> {
    return {
      id: 'a_memory',
      reader: this.#file.reader,
      version: revision,
      revision,
      title: this.#file.reader.title,
      role: 'owner',
      me: this.#me,
      waiting: 0,
      connected: true,
      canUndo: this.#done.length > 0,
      canRedo: this.#undone.length > 0,
      notices: [],
    }
  }
  #tell(): void {
    this.#view = this.#look(this.#view.revision + 1)
    for (const listener of this.#listeners) listener()
  }
  readonly edit = (edits: readonly RawEdit[]): Attempt | undefined => {
    const now = new Date().toISOString(),
      used: string[] = []
    const done = this.#file.request(
      edits,
      {
        ids: { next: newId },
        author: this.#me.id,
        authorName: this.#me.name,
        isOwner: true,
        now,
        upload: (id) => {
          used.push(id)
          return this.#pictures.get(id)
        },
      },
      { now, fresh: 'no' },
    )
    if ('refusal' in done) return done
    // The edit holds them now.
    for (const id of used) this.#pictures.delete(id)
    this.#done = [...this.#done, done]
    this.#undone = []
    this.#tell()
    return undefined
  }
  #back(change: Recorded): Recorded {
    const back = this.#file.accept(change.undo, { now: new Date().toISOString(), fresh: 'no' }, {}, 'undo')
    if ('refusal' in back) throw new Error(back.refusal.message)
    return back
  }
  readonly undo = (): Promise<void> => {
    const last = this.#done.at(-1)
    if (last !== undefined) {
      this.#undone = [...this.#undone, this.#back(last)]
      this.#done = this.#done.slice(0, -1)
      this.#tell()
    }
    return Promise.resolve()
  }
  readonly redo = (): Promise<void> => {
    const last = this.#undone.at(-1)
    if (last !== undefined) {
      this.#done = [...this.#done, this.#back(last)]
      this.#undone = this.#undone.slice(0, -1)
      this.#tell()
    }
    return Promise.resolve()
  }
  readonly forget = (): void => undefined
  readonly sendFile = async (file: { readonly bytes: () => Promise<Uint8Array> }): Promise<string> => {
    const id = newId()
    this.#pictures.set(id, await file.bytes())
    return id
  }
}
