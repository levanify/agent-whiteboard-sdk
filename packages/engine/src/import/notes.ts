/** Counts what an import could not carry over, so that a person reads one line for each kind of loss. */
export class Notes {
  readonly #counts = new Map<string, number>()
  readonly add = (says: string): void => {
    this.#counts.set(says, (this.#counts.get(says) ?? 0) + 1)
  }
  /** For what happens to a whole text and not to one thing in it. */
  readonly once = (says: string): void => {
    this.#counts.set(says, 1)
  }
  get all(): readonly string[] {
    return [...this.#counts].map(([says, count]) => (count === 1 ? says : `${says} (${count} times)`))
  }
}
