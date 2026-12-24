import { z } from 'zod'
import { lastingNumber, record } from '../kernel/define/ids.ts'

export const entity = z.enum(['class', 'er', 'sequence'])
export const cardinality = z.enum(['one', 'zeroOrOne', 'oneOrMany', 'zeroOrMany'])
export const semantic = z.discriminatedUnion('kind', [
  record({ kind: z.literal('inheritance') }),
  record({ kind: z.literal('association') }),
  record({ kind: z.literal('er'), from: cardinality, to: cardinality }),
  record({
    kind: z.literal('message'),
    order: lastingNumber('MessageOrder').refine((n) => Number.isInteger(n) && n >= 0 && n < 1000),
  }),
])

export function compatible(
  link: z.output<typeof semantic> | undefined,
  from: z.output<typeof entity> | undefined,
  to: z.output<typeof entity> | undefined,
) {
  if (link === undefined) return true
  const expected = link.kind === 'message' ? 'sequence' : link.kind === 'er' ? 'er' : 'class'
  return from === expected && to === expected
}
