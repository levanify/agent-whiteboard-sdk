import { type Refusal, refuse } from '../../kernel/define/refusal.ts'

/** Stops the reading of a file from deep inside it. `readingFile` turns it into the refusal that people get. */
export class Unreadable extends Error {
  readonly refusal: Refusal
  constructor(refused: 'invalid' | 'too_large' | 'unsupported', message: string) {
    super(message)
    this.refusal = refuse(refused, message)
  }
}
export async function readingFile<T>(work: () => Promise<T>): Promise<T | Refusal> {
  try {
    return await work()
  } catch (problem) {
    if (problem instanceof Unreadable) return problem.refusal
    throw problem
  }
}

const mostSeconds = 15
/** Reading stops after some time, whatever is in the file. */
export class Clock {
  readonly #now: () => number
  readonly #until: number
  constructor(now: () => number) {
    this.#now = now
    this.#until = now() + mostSeconds * 1000
  }
  readonly check = (): void => {
    if (this.#now() > this.#until)
      throw new Unreadable('too_large', `This file takes longer than ${mostSeconds} seconds to read. Choose less of it`)
  }
}
