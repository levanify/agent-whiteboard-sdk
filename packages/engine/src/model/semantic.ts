import { Schema } from 'effect'
import { lastingNumber, record } from '../kernel/define/ids.ts'
import { oneBy } from '../kernel/define/one-by.ts'

export const entity = Schema.Literals(['class', 'er', 'sequence'])
export const cardinality = Schema.Literals(['one', 'zeroOrOne', 'oneOrMany', 'zeroOrMany'])
export const semantic = oneBy('kind', [
  record({ kind: Schema.Literal('inheritance') }),
  record({ kind: Schema.Literal('association') }),
  record({ kind: Schema.Literal('er'), from: cardinality, to: cardinality }),
  record({
    kind: Schema.Literal('message'),
    order: lastingNumber('MessageOrder').check(Schema.makeFilter((n) => Number.isInteger(n) && n >= 0 && n < 1000)),
  }),
])

export function compatible(
  link: typeof semantic.Type | undefined,
  from: typeof entity.Type | undefined,
  to: typeof entity.Type | undefined,
) {
  if (link === undefined) return true
  const expected = link.kind === 'message' ? 'sequence' : link.kind === 'er' ? 'er' : 'class'
  return from === expected && to === expected
}
