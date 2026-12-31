import { Result, Schema } from 'effect'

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
export type Readable = Schema.ConstraintDecoder<unknown>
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
