import type { Brand } from 'effect'
import type { Lasting } from './ids.ts'

type Branded = { readonly [Key in keyof Brand.Brand<'any'>]: object }
type Names<T> = Exclude<keyof T, symbol>
type Fixed<T extends string | number> = Record<never, 1> extends Record<T, 1> ? false : true
type LastingKey<T> = T extends string | number
  ? T extends Lasting
    ? true
    : T extends Branded
      ? false
      : Fixed<T>
  : true
type Recordable<T> = T extends boolean | null | undefined
  ? true
  : T extends string | number
    ? T extends Lasting
      ? true
      : T extends Branded
        ? false
        : Fixed<T>
    : T extends (...args: never[]) => unknown
      ? false
      : T extends readonly (infer Item)[]
        ? Recordable<Item>
        : T extends object
          ? [T[Names<T>]] extends [never]
            ? true
            : { [K in Names<T>]-?: LastingKey<K> extends true ? Recordable<T[K]> : false }[Names<T>]
          : false
export type MustBeRecordable<T> =
  false extends Recordable<T>
    ? {
        readonly 'A recorded edit cannot hold a position, an address, or a plain string or number. Use an ID, UserText or Amount': never
      }
    : unknown

type Same<A, B> = (<G>() => G extends A ? 1 : 2) extends <G>() => G extends B ? 1 : 2 ? true : false
type Met<T, Seen> = true extends (Seen extends unknown ? Same<T, Seen> : never) ? true : false
type Changeable<T, Seen = never> = T extends string | number | boolean | null | undefined
  ? false
  : T extends Date | ArrayBuffer | SharedArrayBuffer | WeakMap<WeakKey, unknown> | WeakSet<WeakKey>
    ? true
    : T extends ReadonlyMap<infer Key, infer Value>
      ? T extends Map<Key, Value>
        ? true
        : Changeable<Key, Seen> | Changeable<Value, Seen>
      : T extends ReadonlySet<infer Item>
        ? T extends Set<Item>
          ? true
          : Changeable<Item, Seen>
        : T extends (...args: never[]) => infer Result
          ? Changeable<Result, Seen>
          : T extends readonly (infer Item)[]
            ? T extends unknown[]
              ? true
              : Changeable<Item, Seen>
            : T extends object
              ? [Names<T>] extends [never]
                ? false
                : Met<T, Seen> extends true
                  ? false
                  : {
                      [K in Names<T>]-?: NonNullable<T[K]> extends (...args: never[]) => unknown
                        ? false
                        : Same<Pick<T, K>, Readonly<Pick<T, K>>> extends true
                          ? Changeable<T[K], Seen | T>
                          : true
                    }[Names<T>]
              : false
export type MustBeReadonly<T> =
  true extends Changeable<T>
    ? {
        readonly 'This must be readonly all the way down, or someone could change the file through it. Use record() and .readonly()': never
      }
    : unknown
