import { type LateChanges, sendLateChanges } from '@agent-whiteboard/react'

/** Sends what earlier pages of this browser could not send. What came of it stays here until somebody has read it. */
export class LateNews {
  #news: readonly LateChanges[] = []
  readonly #listeners = new Set<() => void>()
  readonly #whenSaved: () => void
  constructor(whenSaved: () => void) {
    this.#whenSaved = whenSaved
    addEventListener('online', () => void this.#send())
  }
  async #send(): Promise<void> {
    const late = await sendLateChanges()
    if (late.saved > 0) this.#whenSaved()
    if (late.saved + late.refused.length + late.left > 0)
      this.#change([...this.#news.filter((one) => one.left === 0), late])
  }
  #change(news: readonly LateChanges[]): void {
    this.#news = news
    for (const listener of this.#listeners) listener()
  }
  readonly read = (): readonly LateChanges[] => this.#news
  readonly subscribe = (listener: () => void): (() => void) => {
    if (this.#listeners.size === 0) void this.#send()
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }
  readonly forget = (one: LateChanges): void => this.#change(this.#news.filter((other) => other !== one))
}
