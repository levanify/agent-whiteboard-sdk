import { Result, Schema } from 'effect'
import { expect, test } from 'vitest'
import { among, exactly, loosely, named } from './exactly.ts'
import { isBase64, isUpTo } from './formats.ts'
import { problemsInFull, problemsOf } from './input-problem.ts'
import { jsonSchema } from './json-schema.ts'
import { mustBe, NotReadable } from './must-be.ts'
import { oneBy } from './one-by.ts'
import { ifReads, readAs, Unread } from './read-as.ts'
import { byDefault, madeFirst, orElse, trimmed, turnedInto } from './rewriting.ts'
import { fieldNames } from './schema-parts.ts'

const reads = (schema: Schema.Codec<unknown, unknown>, given: unknown) => ifReads(schema, given) !== undefined
const proto: unknown = JSON.parse('{"id":"a","__proto__":{"odd":1}}')

test('exactly refuses a key that it does not know, among leaves it out, and loosely keeps it', () => {
  const fields = { id: Schema.String },
    given = { id: 'a', more: 1 }
  expect(ifReads(exactly(fields), given)).toBeUndefined()
  expect(ifReads(exactly(fields), { id: 'a' })).toEqual({ id: 'a' })
  expect(ifReads(among(fields), given)).toEqual({ id: 'a' })
  expect(ifReads(loosely(fields), given)).toEqual(given)
  expect(reads(loosely(fields, Schema.String), given)).toBe(false)
  // A plain Schema.Struct without fields takes a list and a number.
  for (const other of [[], 0, null, 'a']) expect(reads(among({}), other)).toBe(false)
})
test('a key called __proto__ is refused or left out, and never becomes what the object is', () => {
  expect(reads(exactly({ id: Schema.String }), proto)).toBe(false)
  for (const schema of [loosely({ id: Schema.String }), named(Schema.String, Schema.Unknown)]) {
    const read = mustBe<Schema.Codec<unknown, unknown>>(schema, proto)
    expect(read).toEqual({ id: 'a' })
    expect(read).not.toHaveProperty('odd')
  }
})
test('named takes an object only if every key and every value fits', () => {
  const amounts = named(Schema.String.check(Schema.isPattern(/^c_\d$/)), Schema.Finite)
  expect(ifReads(amounts, { c_1: 1, c_2: 2 })).toEqual({ c_1: 1, c_2: 2 })
  for (const wrong of [{ c_1: 'one' }, { other: 1 }, [1], new Map([['c_1', 1]])])
    expect(reads(amounts, wrong)).toBe(false)
})
test('oneBy goes by one field, says which values that can have, and is printed as oneOf', () => {
  const shape = oneBy('kind', [
    exactly({ kind: Schema.Literal('box'), width: Schema.Finite }),
    exactly({ kind: Schema.Literal('dot') }),
  ])
  expect(ifReads(shape, { kind: 'dot' })).toEqual({ kind: 'dot' })
  expect(problemsOf(new Unread(shape, { kind: 'star' }))).toMatchObject([{ path: ['kind'] }])
  expect(problemsInFull(new Unread(shape, { kind: 'box' }))).toContain('→ at width')
  expect(jsonSchema(shape)).toHaveProperty('oneOf')
})
test('readAs keeps what was wrong, ifReads says nothing, and mustBe throws it in words', () => {
  const amount = exactly({ amount: Schema.Finite }),
    read = readAs(amount, { amount: 'many' })
  expect(readAs(amount, { amount: 2 })).toEqual(Result.succeed({ amount: 2 }))
  expect(Result.isFailure(read) && read.failure).toBeInstanceOf(Unread)
  expect(ifReads(amount, { amount: 'many' })).toBeUndefined()
  expect(mustBe(amount, { amount: 2 })).toEqual({ amount: 2 })
  expect(() => mustBe(amount, { amount: 'many' })).toThrow(NotReadable)
  expect(() => mustBe(amount, { amount: 'many' })).toThrow('amount has to be number')
})
test('problemsOf names every problem with its place, and problemsInFull writes one below the other', () => {
  const unread = new Unread(exactly({ a: Schema.String, b: Schema.Array(Schema.Finite) }), { b: [1, 'two'], c: 1 })
  expect(problemsOf(unread).map(({ kind, path }) => [kind, path])).toEqual([
    ['type', ['a']],
    ['type', ['b', 1]],
    ['unknown', []],
  ])
  expect(problemsInFull(unread)).toBe(
    [
      '✖ Unrecognized key: "c"',
      '✖ Invalid input: expected string, received undefined',
      '  → at a',
      '✖ Invalid input: expected number, received string',
      '  → at b[1]',
    ].join('\n'),
  )
})
test('byDefault fills in what is not there, and orElse also what cannot be read', () => {
  const look = exactly({ size: byDefault(Schema.Finite, 14), bold: orElse(Schema.Boolean, false) })
  expect(ifReads(look, {})).toEqual({ size: 14, bold: false })
  expect(ifReads(look, { size: 20, bold: true })).toEqual({ size: 20, bold: true })
  expect(ifReads(look, { bold: 'yes' })).toEqual({ size: 14, bold: false })
  expect(reads(look, { size: 'large' })).toBe(false)
})
test('trimmed, turnedInto and madeFirst change a value before the rules after them see it', () => {
  const name = trimmed.check(Schema.isMinLength(1))
  expect(ifReads(name, '  Ann ')).toBe('Ann')
  expect(reads(name, '   ')).toBe(false)
  expect(
    ifReads(
      turnedInto(Schema.String, (text) => text.length),
      'four',
    ),
  ).toBe(4)
  const revision = madeFirst(Number, Schema.Finite)
  expect(ifReads(revision, '12')).toBe(12)
  expect(reads(revision, 'twelve')).toBe(false)
})
test('isUpTo counts letters and not their halves, and isBase64 wants whole groups of four', () => {
  const short = Schema.String.check(isUpTo(3)),
    data = Schema.String.check(isBase64)
  expect(['abc', '🙂🙂🙂', 'abcd', '🙂🙂🙂🙂', 'x'.repeat(100_000)].map((text) => reads(short, text))).toEqual([
    true,
    true,
    false,
    false,
    false,
  ])
  expect(['', 'aGk=', 'aGk', 'a Gk'].map((text) => ifReads(data, text) !== undefined)).toEqual([
    true,
    true,
    false,
    false,
  ])
})
test('jsonSchema prints what has to be sent and what comes out of it, and fieldNames the fields', () => {
  const asked = exactly({ title: Schema.String.check(isUpTo(200)), count: byDefault(Schema.Finite, 1) })
  expect(jsonSchema(asked, 'input')).toMatchObject({
    type: 'object',
    properties: { title: { type: 'string', maxLength: 200 }, count: { type: 'number', default: 1 } },
    required: ['title'],
    additionalProperties: false,
  })
  expect(jsonSchema(asked, 'output')).toMatchObject({ required: ['title', 'count'] })
  expect(fieldNames(asked)).toEqual(['title', 'count'])
})
