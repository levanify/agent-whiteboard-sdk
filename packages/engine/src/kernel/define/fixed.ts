import { z } from 'zod'

const isPlain = (value: object): boolean => Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype
const partsOf = ({ _zod: { def } }: z.core.$ZodType): readonly unknown[] =>
  'shape' in def ? [def.shape] : Object.values(def)

export function fixed<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value
  if (value instanceof z.core.$ZodType) {
    for (const part of partsOf(value)) fixed(part)
    return value
  }
  if (!isPlain(value) || Object.isFrozen(value)) return value
  Object.freeze(value)
  for (const inside of Object.values(value)) fixed(inside)
  return value
}
