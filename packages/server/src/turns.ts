/** One thing after the other for each name, in the order it was asked for. Other names do not wait. */
export class Turns {
  readonly #last = new Map<string, Promise<void>>()
  take<T>(name: string, work: () => T | Promise<T>): Promise<T> {
    const turn = (this.#last.get(name) ?? Promise.resolve()).then(work)
    const over = turn.then(
      () => undefined,
      () => undefined,
    )
    this.#last.set(name, over)
    void over.then(() => {
      if (this.#last.get(name) === over) this.#last.delete(name)
    })
    return turn
  }
  /** Resolves when nobody has a turn or waits for one. */
  async over(): Promise<void> {
    while (this.#last.size > 0) await Promise.all(this.#last.values())
  }
}
