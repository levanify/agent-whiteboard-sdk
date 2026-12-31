import { Option, Result, Schema, SchemaGetter } from 'effect'
import { readAs } from './read-as.ts'

const whatever = <T>() => Schema.declare((_value): _value is T => true)
const oneWay = <T>() => SchemaGetter.forbidden<never, T>(() => 'This is read in one direction only')

/** The value that stands for a key that is not there. */
export const byDefault = <S extends Schema.Top>(schema: S, value: S['Encoded']) =>
  Schema.optional(whatever<S['Encoded']>())
    .pipe(
      Schema.decodeTo(schema, {
        decode: SchemaGetter.transformOptional((given: Option.Option<S['Encoded'] | undefined>) =>
          Option.some(Option.isSome(given) && given.value !== undefined ? given.value : value),
        ),
        encode: SchemaGetter.passthroughSupertype<S['Encoded'] | undefined, S['Encoded']>(),
      }),
    )
    .annotate({ default: value })

/** The value that stands for everything that cannot be read. */
export const orElse = <S extends Schema.ConstraintDecoder<unknown>>(schema: S, value: S['Type']) =>
  Schema.optional(Schema.Unknown)
    .pipe(
      Schema.decodeTo(whatever<S['Type']>(), {
        decode: SchemaGetter.transformOptional((given: Option.Option<unknown>) =>
          Option.some(Result.getOrElse(readAs(schema, Option.getOrUndefined(given)), () => value)),
        ),
        encode: oneWay(),
      }),
    )
    .annotate({ default: value })

export const turnedInto = <S extends Schema.Top, T>(from: S, make: (value: S['Type']) => T) =>
  from.pipe(Schema.decodeTo(whatever<T>(), { decode: SchemaGetter.transform(make), encode: oneWay() }))

export const madeFirst = <S extends Schema.Top>(make: (value: unknown) => S['Encoded'], to: S) =>
  Schema.Unknown.pipe(
    Schema.decodeTo(to, {
      decode: SchemaGetter.transform(make),
      encode: SchemaGetter.passthroughSupertype<S['Encoded'], unknown>(),
    }),
  )

/** Changes what was read. The rules before this see the value as it was, and the rules after it the new one. */
export const rewritten = <S extends Schema.Top>(schema: S, change: (value: S['Type']) => S['Type']) =>
  turnedInto(schema, change).annotate({ rewrites: true })
export const trimmed = rewritten(Schema.String, (text) => text.trim())
