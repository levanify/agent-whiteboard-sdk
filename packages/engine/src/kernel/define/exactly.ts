import { Schema } from 'effect'

export const isObject = (value: unknown): value is Readonly<Record<PropertyKey, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
/** Not of a class. */
export const isPlain = (value: unknown): boolean =>
  isObject(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value))

/** A rule about what was given, and not about what was read from it: only there are the keys that nobody knows. */
const given = <S extends Schema.Top>(
  schema: S,
  holds: (value: unknown) => boolean,
  says: Schema.Annotations.Filter,
): S['Rebuild'] => schema.rebuild(Schema.flip(Schema.flip(schema).check(Schema.makeFilter(holds, says))).ast)

/** An object with these keys and no others. */
export function exactly<const Fields extends Schema.Struct.Fields>(fields: Fields): Schema.Struct<Fields> {
  const known = new Set(Object.keys(fields)),
    holds = (value: unknown): boolean => {
      if (!isObject(value)) return false
      for (const key in value) if (!known.has(key)) return false
      return true
    }
  return given(Schema.Struct(fields), holds, { closed: true, expected: 'no other keys' })
}
/** An object with these keys, that leaves out all others. Without a key, a plain Schema.Struct takes every value but null. */
export const among = <const Fields extends Schema.Struct.Fields>(fields: Fields): Schema.Struct<Fields> =>
  given(Schema.Struct(fields), isObject, { expected: 'object' })

/** Set on a plain object it would change what the object is. */
const isSafe = Schema.makeFilter((key: string) => key !== '__proto__')
/** An object with these keys, that also keeps all others. */
export function loosely<const Fields extends Schema.Struct.Fields>(
  fields: Fields,
): Schema.StructWithRest<Schema.Struct<Fields>, readonly [Schema.$Record<Schema.String, Schema.Unknown>]>
export function loosely<const Fields extends Schema.Struct.Fields, Others extends Schema.Top>(
  fields: Fields,
  others: Others,
): Schema.StructWithRest<Schema.Struct<Fields>, readonly [Schema.$Record<Schema.String, Others>]>
export function loosely(fields: Schema.Struct.Fields, others: Schema.Top = Schema.Unknown) {
  return Schema.StructWithRest(Schema.Struct(fields), [Schema.Record(Schema.String.check(isSafe), others)])
}

/** An object in which every key fits. */
export function named<Key extends Schema.Record.Key & Schema.Codec<string, string>, Value extends Schema.Top>(
  key: Key,
  value: Value,
): Schema.$Record<Key, Value>
export function named(key: Schema.Codec<string, string>, value: Schema.Top) {
  const fits = Schema.is(key)
  return given(
    Schema.Record(Schema.make<Schema.Record.Key>(key.check(isSafe).ast), value),
    (names) => isPlain(names) && Object.keys(Object(names)).every((name) => name === '__proto__' || fits(name)),
    { expected: 'names that fit' },
  )
}
