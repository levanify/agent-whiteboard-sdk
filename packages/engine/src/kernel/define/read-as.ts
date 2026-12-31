import { Result, Schema } from 'effect'
import { problemWith } from './input-problem.ts'

/** What was given and the shape it does not have. What is wrong with it is only looked for when somebody asks. */
export class Unread {
  readonly schema: Schema.Constraint
  readonly given: unknown
  constructor(schema: Schema.Constraint, given: unknown) {
    this.schema = schema
    this.given = given
    Object.freeze(this)
  }
}
export class NotReadable extends Error {
  readonly unread: Unread
  constructor(unread: Unread) {
    super(problemWith(unread))
    this.name = 'NotReadable'
    this.unread = unread
  }
}
type Readable = Schema.ConstraintDecoder<unknown>
type Reader = (given: unknown) => Result.Result<unknown, unknown>
const readers = new WeakMap<Readable, Reader>()
function readerOf<S extends Readable>(schema: S): (given: unknown) => Result.Result<S['Type'], unknown>
function readerOf(schema: Readable): Reader {
  const known = readers.get(schema)
  if (known !== undefined) return known
  const reader = Schema.decodeUnknownResult(schema)
  readers.set(schema, reader)
  return reader
}
export const readAs = <S extends Readable>(schema: S, given: unknown): Result.Result<S['Type'], Unread> =>
  Result.mapError(readerOf(schema)(given), () => new Unread(schema, given))

export const ifReads = <S extends Readable>(schema: S, given: unknown): S['Type'] | undefined =>
  Result.getOrUndefined(readerOf(schema)(given))

const json = Schema.fromJsonString(Schema.Unknown)
/** What a text says in JSON, or nothing if it is not JSON. */
export const jsonIn = (text: string): unknown => ifReads(json, text)

/** For what cannot be wrong, and for what has to stop everything if it is. */
export function mustBe<S extends Readable>(schema: S, given: unknown): S['Type'] {
  const read = readerOf(schema)(given)
  if (Result.isFailure(read)) throw new NotReadable(new Unread(schema, given))
  return read.success
}
