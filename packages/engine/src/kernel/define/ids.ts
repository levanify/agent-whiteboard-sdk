import { type Brand, Schema } from 'effect'
import { exactly } from './exactly.ts'
import { isUpTo } from './formats.ts'

const lasting: unique symbol = Symbol('lasting')
const permanent: unique symbol = Symbol('permanent')
export type Lasting = { readonly [lasting]: true }
export type Permanent = Lasting & { readonly [permanent]: true }
type Letter =
  | 'a'
  | 'b'
  | 'c'
  | 'd'
  | 'e'
  | 'f'
  | 'g'
  | 'h'
  | 'i'
  | 'j'
  | 'k'
  | 'l'
  | 'm'
  | 'n'
  | 'o'
  | 'p'
  | 'q'
  | 'r'
  | 's'
  | 't'
  | 'u'
  | 'v'
  | 'w'
  | 'x'
  | 'y'
  | 'z'

export type LastingIdOf<Name extends string, Prefix extends string> = `${Prefix}${string}` &
  Permanent &
  Brand.Brand<Name>
export interface LastingIdSchema<Name extends string, Prefix extends string>
  extends Schema.Codec<LastingIdOf<Name, Prefix>, string> {}
export type LastingTextOf<Name extends string> = string & Lasting & Brand.Brand<Name>
export interface LastingTextSchema<Name extends string> extends Schema.Codec<LastingTextOf<Name>, string> {}
export type LastingNumberOf<Name extends string> = number & Lasting & Brand.Brand<Name>
export interface LastingNumberSchema<Name extends string> extends Schema.Codec<LastingNumberOf<Name>, number> {}

export function lastingId<const Name extends string, const Prefix extends `${Letter}_`>(
  name: Name,
  prefix: Prefix,
): LastingIdSchema<Name, Prefix>
export function lastingId(name: string, prefix: string): Schema.Codec<string, string> {
  return Schema.String.check(Schema.isPattern(new RegExp(`^${prefix}[0-9A-Za-z]+$`), { message: `Not a ${name}` }))
}
const idShape = /^[a-z]_[0-9A-Za-z]+$/
export function idIn<Name extends string, const Prefix extends `${Letter}_`>(
  schema: LastingIdSchema<Name, Prefix>,
  prefix: Prefix,
  text: string | undefined,
): LastingIdOf<Name, Prefix> | undefined
export function idIn(_schema: unknown, prefix: string, text: string | undefined): string | undefined {
  return text?.startsWith(prefix) === true && idShape.test(text) ? text : undefined
}
export function lastingText<const Name extends string>(
  name: Name,
  most?: number,
  shape?: RegExp,
): LastingTextSchema<Name>
export function lastingText(name: string, most = 10_000_000, shape?: RegExp): Schema.Codec<string, string> {
  const text = Schema.String.check(isUpTo(most))
  return shape === undefined ? text : text.check(Schema.isPattern(shape, { message: `Not a ${name}` }))
}
export function lastingNumber<const Name extends string>(name: Name): LastingNumberSchema<Name>
export function lastingNumber(_name: string): Schema.Codec<number, number> {
  return Schema.Finite
}

export function trusted<Name extends string>(schema: LastingNumberSchema<Name>): (n: number) => LastingNumberOf<Name>
export function trusted(_schema: unknown): (n: number) => number {
  return (n) => n
}

export const UserText: LastingTextSchema<'UserText'> = lastingText('UserText')
export type UserText = typeof UserText.Type
export const Amount: LastingNumberSchema<'Amount'> = lastingNumber('Amount')
export type Amount = typeof Amount.Type

export const ArtifactId: LastingIdSchema<'ArtifactId', 'a_'> = lastingId('ArtifactId', 'a_')
export type ArtifactId = typeof ArtifactId.Type
export const ChangeId: LastingIdSchema<'ChangeId', 'h_'> = lastingId('ChangeId', 'h_')
export type ChangeId = typeof ChangeId.Type
export const RequestId: LastingIdSchema<'RequestId', 'q_'> = lastingId('RequestId', 'q_')
export type RequestId = typeof RequestId.Type
export const KeptXml: LastingTextSchema<'KeptXml'> = lastingText('KeptXml', 70_000_000)
export type KeptXml = typeof KeptXml.Type
export const Moment: LastingTextSchema<'Moment'> = lastingText('Moment', 40)
export type Moment = typeof Moment.Type
/** Whoever says who people are makes these, so the shape is theirs. */
export const PersonId: LastingTextSchema<'PersonId'> = lastingText('PersonId', 100, /^[\w-]+$/)
export type PersonId = typeof PersonId.Type
export const CommentId: LastingIdSchema<'CommentId', 'm_'> = lastingId('CommentId', 'm_')
export type CommentId = typeof CommentId.Type

export const Revision = Schema.Natural.pipe(Schema.brand('Revision'))
export type Revision = typeof Revision.Type
export const Address = Schema.String.check(Schema.isMinCodePoints(1), isUpTo(2_000)).pipe(Schema.brand('Address'))
export type Address = typeof Address.Type
export const Position = Schema.Int.check(Schema.isGreaterThan(0)).pipe(Schema.brand('Position'))
export type Position = typeof Position.Type

export const Place = Schema.String.pipe(Schema.brand('Place'))
export type Place = typeof Place.Type

export function counting<const Name extends string>(name: Name): Schema.Codec<number & Brand.Brand<Name>, number>
export function counting(_name: string): Schema.Codec<number, number> {
  return Schema.Natural
}
export const record = <const Shape extends Schema.Struct.Fields>(shape: Shape) =>
  exactly(shape).annotate({ readOnly: true })
export const told = <const Shape extends Schema.Struct.Fields>(shape: Shape) =>
  Schema.Struct(shape).annotate({ readOnly: true })
export const listOf = <T extends Schema.Constraint>(item: T) => Schema.Array(item).annotate({ readOnly: true })

export type NonEmpty<T> = readonly [T, ...T[]]
export const nonEmpty = <S extends Schema.Constraint>(item: S) =>
  Schema.TupleWithRest(Schema.Tuple([item]), [item]).annotate({ readOnly: true })
const differ = (list: readonly unknown[]): boolean => new Set(list).size === list.length
export const someOf = <S extends Schema.Codec<string, unknown>>(id: S) =>
  Schema.TupleWithRest(Schema.Tuple([id]), [id])
    .check(Schema.makeFilter((list: readonly unknown[]) => differ(list), { message: 'The same one twice' }))
    .annotate({ readOnly: true })
export function each<T, U>(list: NonEmpty<T>, make: (item: T) => U): NonEmpty<U> {
  const [first, ...rest] = list
  return [make(first), ...rest.map(make)]
}
export function some<T>(list: readonly T[]): NonEmpty<T> | undefined {
  const [first, ...rest] = list
  return first === undefined ? undefined : [first, ...rest]
}
