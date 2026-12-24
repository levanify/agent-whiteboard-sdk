import type { Change, LiveEvent } from '@agent-whiteboard/engine'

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
  readonly #changeAfter: (revision: number) => Change | undefined
  constructor(after: number, changeAfter: (revision: number) => Change | undefined) {
    this.#sent = after
    this.#changeAfter = changeAfter
  }
  put(event: LiveEvent): void {
    if (event.kind === 'changed') {
      this.#newest = event.change
      this.#isBehind = true
    } else if (event.kind === 'closed') {
      this.#queue = [event]
      this.#isBehind = false
      // The newest of each kind says how things are now.
    } else this.#queue = [...this.#queue.filter(({ kind }) => kind !== event.kind), event]
  }
  /** Changes and all else take turns, so that neither waits for the end of the other. */
  next(): LiveEvent | undefined {
    const [event, ...rest] = this.#queue
    if (this.#isBehind && (this.#isChangesTurn || event === undefined)) {
      this.#isChangesTurn = false
      const change = this.#newest?.revision === this.#sent + 1 ? this.#newest : this.#changeAfter(this.#sent)
      if (change !== undefined) {
        this.#sent = change.revision
        return { kind: 'changed', change }
      }
      this.#isBehind = false
      this.#newest = undefined
    }
    this.#isChangesTurn = true
    this.#queue = rest
    return event
  }
}
