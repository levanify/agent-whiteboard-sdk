import { Result, type Schema } from 'effect'
import { fixed } from './fixed.ts'
import { problemWith } from './input-problem.ts'
import { readAs } from './read-as.ts'
import { isRefusal, type Refusal, refuse } from './refusal.ts'

export interface InShape {
  readonly edit: string
  readonly version: number
  readonly recorded: unknown
}
type Next = (recorded: unknown) => Refusal<'invalid'> | { readonly recorded: unknown }
export interface OlderShape {
  readonly version: number
  readonly stored: Schema.Codec<unknown, unknown>
  readonly next: Next
}
interface Older<Stored> {
  readonly version: number
  readonly stored: Schema.Codec<Stored, unknown>
  readonly next: (recorded: Stored) => unknown
}
export const olderShape = <Stored>({ version, stored, next }: Older<Stored>): OlderShape =>
  Object.freeze<OlderShape>({
    version,
    stored: fixed(stored),
    next: (recorded) => {
      const read = readAs(stored, recorded)
      return Result.isSuccess(read) ? { recorded: next(read.success) } : refuse('invalid', problemWith(read.failure))
    },
  })

interface Versions {
  readonly name: string
  readonly version: number
  readonly older?: readonly OlderShape[] | undefined
}
export function unbroken({ name, version, older = [] }: Versions): readonly OlderShape[] {
  if (older.some((o, i) => o.version !== version - older.length + i) || (older[0]?.version ?? 1) < 1)
    throw new Error(`${name} has to read every version from its oldest one up to ${version - 1}, in order`)
  return older
}
export function inNewestShape({ name, version, older = [] }: Versions, stored: InShape): InShape | Refusal<'invalid'> {
  if (stored.version === version) return stored
  const from = older.findIndex((o) => o.version === stored.version)
  if (from < 0)
    return refuse(
      'invalid',
      `${name} was recorded as version ${stored.version}, and only ${[...older.map((o) => o.version), version].join(', ')} can be read here`,
    )
  let recorded = stored.recorded
  for (const shape of older.slice(from)) {
    const next = shape.next(recorded)
    if (isRefusal(next)) return next
    recorded = next.recorded
  }
  return { edit: stored.edit, version, recorded }
}
