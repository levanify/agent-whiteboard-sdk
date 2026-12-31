import { Schema } from 'effect'

const isPlain = (value: object): boolean => Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype

export function fixed<T>(value: T): T {
  if (Schema.isSchema(value)) {
    for (const part of Object.values(value))
      if (Schema.isSchema(part) || (typeof part === 'object' && part !== null)) fixed(part)
    return value
  }
  if (typeof value !== 'object' || value === null || !isPlain(value) || Object.isFrozen(value)) return value
  Object.freeze(value)
  for (const inside of Object.values(value)) fixed(inside)
  return value
}
