import {
  type Attempt,
  type BoardReader,
  board as boardType,
  type FileHost,
  type FileView,
  OpenArtifact,
  refuse,
} from '@agent-whiteboard/engine'
import { phrase } from './language/phrase.ts'

/** A board as it was at one moment. It can be looked at in the editor, and nothing on it can be changed. */
export class StillBoard implements FileHost<BoardReader> {
  readonly #listeners = new Set<() => void>()
  #view: FileView<BoardReader>
  constructor(id: string, title: string, revision: number, saved: Uint8Array) {
    this.#view = {
      id,
      reader: new OpenArtifact(boardType, saved).reader,
      version: 0,
      revision,
      title,
      role: 'viewer',
      me: undefined,
      members: [],
      waiting: 0,
      connected: true,
      canUndo: false,
      canRedo: false,
      notices: [],
    }
  }
  readonly view = (): FileView<BoardReader> => this.#view
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }
  /** Shows a frame or connector in the middle of the editor. */
  readonly goTo = (place: string): void => {
    this.#view = { ...this.#view, goTo: { place, turn: (this.#view.goTo?.turn ?? 0) + 1 } }
    for (const listener of this.#listeners) listener()
  }
  readonly edit = (): Attempt => ({
    refusal: refuse('not_allowed', 'This is an earlier version. Restore it, or make a new board from it'),
    index: 0,
  })
  readonly undo = (): Promise<void> => Promise.resolve()
  readonly redo = (): Promise<void> => Promise.resolve()
  readonly here = (): void => undefined
  readonly forget = (): void => undefined
  readonly sendFile = (): Promise<string> => Promise.reject(new Error(phrase('An earlier version cannot be changed')))
}
