import type { PrivateNote, PrivateRound } from '@agent-whiteboard/engine'
import { phrase } from './language/phrase.ts'
import type { Say } from './together.ts'

export interface OwnNote {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly words: string
}
/** What this person wrote and the server had not saved when all was revealed. Without a note, they deleted it. */
export interface LateNote {
  readonly id: string
  readonly note: OwnNote | undefined
}
/** One thing that this person did to their private notes. Without a note there was none, or it was deleted. */
export type NoteStep = readonly {
  readonly id: string
  readonly before: OwnNote | undefined
  readonly after: OwnNote | undefined
}[]
interface KeptNote {
  readonly round: string
  readonly id: string
  readonly note: OwnNote | undefined
}
/** What the board that the notes are for does with them. */
export interface NoteKeeper {
  /** Keeps the newest of a note until the server has it, also beyond this page. */
  readonly keep: (round: string, id: string, note: OwnNote | undefined) => void
  readonly saved: (id: string) => void
  /** Something was done that can be undone. */
  readonly did: (step: NoteStep) => void
  /** The notes are on the board now, so nothing that was done to them before can be undone. */
  readonly over: () => void
}
/**
 * From the press of the button until the server says that private notes are on. A note that is written meanwhile must
 * not be public either.
 */
const beginning: PrivateRound = { id: '', byName: '', notes: [] }
/** While somebody goes on writing one note, it is sent this often at most. */
const saveEvery = 400

/**
 * The private notes of this person. They show at once, and are saved while they are written, so that neither closing
 * the page nor a sudden reveal loses more than a moment. What could not be saved stays here and is tried again.
 */
export class PrivateWriting {
  readonly #say: Say
  readonly #changed: () => void
  #round: PrivateRound | null = null
  /** The newest of each note that the server does not have yet. */
  readonly #unsaved = new Map<string, OwnNote | undefined>()
  #late: readonly LateNote[] = []
  readonly #failed = new Map<string, string>()
  #saving = false
  /** Whether the server has been asked to turn private notes on, and did not answer yet. */
  #begins = false
  /** Notes as they were before what is being done to them now. */
  readonly #before = new Map<string, OwnNote | undefined>()
  keeper: NoteKeeper | undefined
  constructor(say: Say, changed: () => void) {
    this.#say = say
    this.#changed = changed
  }

  /** Goes on with what was on when this board was open here before, and with what the server did not get then. */
  resume(round: PrivateRound | null, kept: readonly KeptNote[]): void {
    this.#round = round
    this.takeUp(kept)
  }
  /** Goes on with what another window of this person could not send. */
  takeUp(kept: readonly KeptNote[]): void {
    for (const { round, id, note } of kept) {
      this.#round ??= round === '' ? beginning : { ...beginning, id: round }
      if (round === '' || round === this.#round.id) this.#unsaved.set(id, note)
      else this.#late = [...this.#late, { id, note }]
    }
    if (this.#round?.id === '')
      for (const id of this.#unsaved.keys()) this.#failed.set(id, phrase('Private notes were not turned on'))
    this.#changed()
    void this.#save()
  }
  /** Turns private notes on. Here they are on at once. */
  async begin(): Promise<string | undefined> {
    if (this.#round !== null) return phrase('Private notes are on already')
    this.#round = beginning
    this.#begins = true
    this.#changed()
    const wrong = await this.#say('POST', 'round', {})
    this.#begins = false
    if (this.#round.id !== '' || wrong === undefined) return wrong
    // What was written meanwhile stays with its writer, who can delete it or show it.
    if (this.#unsaved.size === 0) this.#round = null
    for (const id of this.#unsaved.keys()) this.#failed.set(id, wrong)
    this.#changed()
    return wrong
  }
  /** Ends private notes that the server never turned on. */
  giveUp(): string | undefined {
    if (this.#begins) return phrase('Private notes are still being turned on. Try again in a moment')
    this.#leave()
    this.#round = null
    this.#changed()
    return undefined
  }
  #leave(): void {
    this.#late = [...this.#late, ...Array.from(this.#unsaved, ([id, note]) => ({ id, note }))]
    this.#unsaved.clear()
    this.#failed.clear()
    this.#before.clear()
    this.keeper?.over()
  }
  hear(round: PrivateRound | null): void {
    if (this.#round?.id === '' && round === null) return
    if (this.#round !== null && this.#round.id !== '' && this.#round.id !== round?.id) this.#leave()
    this.#round = round
    // A new line to the server is a good moment to try what failed before.
    if (this.#unsaved.size > 0) void this.#save()
  }
  /** Gives what came too late for the reveal, once. */
  takeLate(isReady: (id: string) => boolean): readonly LateNote[] {
    const ready = this.#late.filter(({ id }) => isReady(id))
    if (ready.length > 0) this.#late = this.#late.filter((one) => !ready.includes(one))
    return ready
  }
  /** Whether the server has all of it. */
  get isSaved(): boolean {
    return this.#unsaved.size === 0
  }
  get hasLate(): boolean {
    return this.#late.length > 0
  }
  /** Notes that are only here, with what the server said about them. */
  readonly failed = (): ReadonlyMap<string, string> => new Map(this.#failed)
  view(): PrivateRound | null {
    if (this.#round === null || this.#unsaved.size === 0) return this.#round
    const { id: _id, byName: _name, notes } = this.#round
    const kept = notes.flatMap((note): readonly PrivateNote[] => {
      if (!this.#unsaved.has(note.id)) return [note]
      const mine = this.#unsaved.get(note.id)
      return mine === undefined ? [] : [{ ...mine, whose: 'mine', byName: note.byName }]
    })
    const there = new Set(notes.map(({ id }) => id))
    const added = [...this.#unsaved.values()].flatMap((note): readonly PrivateNote[] =>
      note === undefined || there.has(note.id) ? [] : [{ ...note, whose: 'mine', byName: '' }],
    )
    return { ...this.#round, notes: [...kept, ...added] }
  }

  readonly write = (note: OwnNote): void => this.#put(note.id, note)
  readonly remove = (id: string): void => this.#put(id, undefined)
  /** What was written or removed since the last time is one thing to undo. */
  readonly settle = (): void => {
    const step = Array.from(this.#before, ([id, before]) => ({ id, before, after: this.#own(id) })).filter(
      ({ before, after }) => JSON.stringify(before) !== JSON.stringify(after),
    )
    this.#before.clear()
    if (step.length > 0) this.keeper?.did(step)
  }
  readonly undo = (step: NoteStep): void => this.#take(step, 'before')
  readonly redo = (step: NoteStep): void => this.#take(step, 'after')
  #take(step: NoteStep, which: 'before' | 'after'): void {
    if (this.#round === null) return
    for (const one of step) this.#put(one.id, one[which])
    this.#before.clear()
  }
  #own(id: string): OwnNote | undefined {
    const note = this.view()?.notes.find((one) => one.id === id)
    return note?.whose === 'mine' ? { id, x: note.x, y: note.y, words: note.words } : undefined
  }
  #put(id: string, note: OwnNote | undefined): void {
    if (this.#round === null) this.#late = [...this.#late.filter((one) => one.id !== id), { id, note }]
    else {
      if (!this.#before.has(id)) this.#before.set(id, this.#own(id))
      this.#unsaved.set(id, note)
      this.keeper?.keep(this.#round.id, id, note)
    }
    this.#changed()
    void this.#save()
  }
  async #save(): Promise<void> {
    if (this.#saving) return
    this.#saving = true
    const tried = new Map<string, OwnNote | undefined>()
    for (;;) {
      const round = this.#round,
        next = [...this.#unsaved].find(([id, note]) => !tried.has(id) || tried.get(id) !== note)
      if (round === null || round.id === '' || next === undefined) break
      const [id, note] = next
      if (tried.has(id)) await new Promise((done) => setTimeout(done, saveEvery))
      // It may have been written on since.
      const newest = this.#unsaved.has(id) ? this.#unsaved.get(id) : note
      tried.set(id, newest)
      if (this.#round?.id !== round.id || !this.#unsaved.has(id)) continue
      const wrong =
        newest === undefined
          ? await this.#say('DELETE', `private-note/${id}`)
          : await this.#say('POST', 'private-note', { round: round.id, ...newest })
      if (this.#round?.id !== round.id) continue
      if (wrong === undefined) this.#failed.delete(id)
      else this.#failed.set(id, wrong)
      if (wrong === undefined && this.#unsaved.has(id) && this.#unsaved.get(id) === newest) {
        this.#round = this.view()
        this.#unsaved.delete(id)
        this.keeper?.saved(id)
      }
      this.#changed()
    }
    this.#saving = false
  }
}
