import type { Change, LiveEvent } from '@agent-whiteboard/engine'
import { queued } from './rules/line.ts'

/**
 * What one window still has to hear. A reader can be slow or start far behind, so changes do not wait here: they
 * are read one at a time, when the reader has taken the one before.
 */
export class Line {
  #queue: readonly LiveEvent[] = []
  #sent: number
  #newest: Change | undefined
  #isBehind = true
  #isChangesTurn = false
  #isClosed = false
  #isOver = false
  #wake = (): void => undefined
  readonly #changeAfter: (revision: number) => Promise<Change | undefined>
  constructor(after: number, changeAfter: (revision: number) => Promise<Change | undefined>) {
    this.#sent = after
    this.#changeAfter = changeAfter
  }
  put(event: LiveEvent): void {
    if (event.kind === 'changed') {
      this.#newest = event.change
      this.#isBehind = true
    } else this.#queue = queued(this.#queue, event)
    if (event.kind === 'closed') this.#isClosed = true
    this.#wake()
  }
  /** Nobody listens any more. */
  end(): void {
    this.#isOver = true
    this.#wake()
  }
  /** Waits for the next event, and gives nothing if there is none for so many milliseconds. */
  async next(patience: number): Promise<LiveEvent | undefined> {
    for (;;) {
      const event = (await this.#change()) ?? this.#other()
      if (event !== undefined || this.#isOver) return event
      if (this.#isBehind && !this.#isClosed) continue
      const isQuiet = await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(true), patience)
        this.#wake = () => {
          clearTimeout(timer)
          resolve(false)
        }
      })
      if (isQuiet) return undefined
    }
  }
  /** Changes and all else take turns, so that neither waits for the end of the other. */
  async #change(): Promise<LiveEvent | undefined> {
    if (!this.#isBehind || this.#isClosed || (!this.#isChangesTurn && this.#queue.length > 0)) return undefined
    this.#isChangesTurn = false
    // Before the change is read, because one that comes meanwhile sets it again.
    this.#isBehind = false
    const newest = this.#newest
    const change = newest?.revision === this.#sent + 1 ? newest : await this.#changeAfter(this.#sent)
    if (change === undefined) {
      if (!this.#isBehind) this.#newest = undefined
      return undefined
    }
    this.#isBehind = true
    // The end came while it was read, and nothing goes after that.
    if (this.#isClosed) return undefined
    this.#sent = change.revision
    return { kind: 'changed', change }
  }
  #other(): LiveEvent | undefined {
    const [event, ...rest] = this.#queue
    this.#isChangesTurn = true
    this.#queue = rest
    return event
  }
}
