import { Result } from 'effect'
import { problemWith } from './input-problem.ts'
import { type Readable, readAs, type Unread } from './read-as.ts'

export class NotReadable extends Error {
  readonly unread: Unread
  constructor(unread: Unread) {
    super(problemWith(unread))
    this.name = 'NotReadable'
    this.unread = unread
  }
}

/** For what cannot be wrong, and for what has to stop everything if it is. */
export function mustBe<S extends Readable>(schema: S, given: unknown): S['Type'] {
  const read = readAs(schema, given)
  if (Result.isFailure(read)) throw new NotReadable(read.failure)
  return read.success
}
