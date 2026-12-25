import { z } from 'zod'

const lasting: unique symbol = Symbol('lasting')
const permanent: unique symbol = Symbol('permanent')
export type Lasting = z.core.$brand<typeof lasting>
export type Permanent = Lasting & z.core.$brand<typeof permanent>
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
  z.core.$brand<Name>
export interface LastingIdSchema<Name extends string, Prefix extends string>
  extends z.ZodType<LastingIdOf<Name, Prefix>, string> {}
export type LastingTextOf<Name extends string> = string & Lasting & z.core.$brand<Name>
export interface LastingTextSchema<Name extends string> extends z.ZodType<LastingTextOf<Name>, string> {}
export type LastingNumberOf<Name extends string> = number & Lasting & z.core.$brand<Name>
export interface LastingNumberSchema<Name extends string> extends z.ZodType<LastingNumberOf<Name>, number> {}

export function lastingId<const Name extends string, const Prefix extends `${Letter}_`>(
  name: Name,
  prefix: Prefix,
): LastingIdSchema<Name, Prefix>
export function lastingId(name: string, prefix: string): z.ZodType<string, string> {
  return z.string().regex(new RegExp(`^${prefix}[0-9A-Za-z]+$`), `Not a ${name}`)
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
export function lastingText(name: string, most = 10_000_000, shape?: RegExp): z.ZodType<string, string> {
  return shape === undefined ? z.string().max(most) : z.string().max(most).regex(shape, `Not a ${name}`)
}
export function lastingNumber<const Name extends string>(name: Name): LastingNumberSchema<Name>
export function lastingNumber(_name: string): z.ZodType<number, number> {
  return z.number()
}

export function trusted<Name extends string>(schema: LastingNumberSchema<Name>): (n: number) => LastingNumberOf<Name>
export function trusted(_schema: unknown): (n: number) => number {
  return (n) => n
}

export const UserText: LastingTextSchema<'UserText'> = lastingText('UserText')
export type UserText = z.infer<typeof UserText>
export const Amount: LastingNumberSchema<'Amount'> = lastingNumber('Amount')
export type Amount = z.infer<typeof Amount>

export const ArtifactId: LastingIdSchema<'ArtifactId', 'a_'> = lastingId('ArtifactId', 'a_')
export type ArtifactId = z.infer<typeof ArtifactId>
export const ChangeId: LastingIdSchema<'ChangeId', 'h_'> = lastingId('ChangeId', 'h_')
export type ChangeId = z.infer<typeof ChangeId>
export const RequestId: LastingIdSchema<'RequestId', 'q_'> = lastingId('RequestId', 'q_')
export type RequestId = z.infer<typeof RequestId>
export const KeptXml: LastingTextSchema<'KeptXml'> = lastingText('KeptXml', 70_000_000)
export type KeptXml = z.infer<typeof KeptXml>
export const Moment: LastingTextSchema<'Moment'> = lastingText('Moment', 40)
export type Moment = z.infer<typeof Moment>
/** Whoever says who people are makes these, so the shape is theirs. */
export const PersonId: LastingTextSchema<'PersonId'> = lastingText('PersonId', 100, /^[\w-]+$/)
export type PersonId = z.infer<typeof PersonId>
export const CommentId: LastingIdSchema<'CommentId', 'm_'> = lastingId('CommentId', 'm_')
export type CommentId = z.infer<typeof CommentId>

export const Revision = z.number().int().nonnegative().brand<'Revision'>()
export type Revision = z.infer<typeof Revision>
export const Address = z.string().min(1).max(2_000).brand<'Address'>()
export type Address = z.infer<typeof Address>
export const Position = z.number().int().positive().brand<'Position'>()
export type Position = z.infer<typeof Position>

export const Place = z.string().brand<'Place'>()
export type Place = z.infer<typeof Place>

export const counting = <const Name extends string>(_name: Name) => z.number().int().nonnegative().brand<Name>()
export const record = <const Shape extends z.core.$ZodLooseShape>(shape: Shape) => z.strictObject(shape).readonly()
export const told = <const Shape extends z.core.$ZodLooseShape>(shape: Shape) => z.object(shape).readonly()
export const listOf = <T extends z.ZodType>(item: T) => z.array(item).readonly()

export type NonEmpty<T> = readonly [T, ...T[]]
export const nonEmpty = <S extends z.ZodType>(item: S) => z.tuple([item], item).readonly()
const differ = (list: readonly unknown[]): boolean => new Set(list).size === list.length
export const someOf = <S extends z.ZodType<string>>(id: S) =>
  z
    .tuple([id], id)
    .refine((list) => Array.isArray(list) && differ(list), 'The same one twice')
    .readonly()
export function each<T, U>(list: NonEmpty<T>, make: (item: T) => U): NonEmpty<U> {
  const [first, ...rest] = list
  return [make(first), ...rest.map(make)]
}
export function some<T>(list: readonly T[]): NonEmpty<T> | undefined {
  const [first, ...rest] = list
  return first === undefined ? undefined : [first, ...rest]
}
