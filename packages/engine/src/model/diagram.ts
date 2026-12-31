import { Schema } from 'effect'
import { exactly } from '../kernel/define/exactly.ts'
import { isUpTo } from '../kernel/define/formats.ts'
import { record } from '../kernel/define/ids.ts'
import { oneBy } from '../kernel/define/one-by.ts'
import { refuse } from '../kernel/define/refusal.ts'
import { byDefault } from '../kernel/define/rewriting.ts'
import { cardinality, entity } from './semantic.ts'

const key = Schema.String.check(Schema.isPattern(/^[a-zA-Z_][a-zA-Z_0-9-]*$/), isUpTo(256))
const text = Schema.String.check(isUpTo(32767)),
  words = text.check(Schema.isPattern(/\S/))
const fields = {
  from: key,
  to: key,
  label: byDefault(text, ''),
  dash: Schema.optional(Schema.Literal('dashed')),
  counts: Schema.optional(exactly(Schema.Struct({ from: Schema.optional(words), to: Schema.optional(words) }).fields)),
}
/** The relations of a class diagram that are lines with ends of their own. The other kinds say by themselves what they mean. */
export const plainRelations = {
  composition: { fromHead: 'diamond', toHead: 'none' },
  aggregation: { fromHead: 'diamondOpen', toHead: 'none' },
  dependency: { toHead: 'arrow', dash: 'dashed' },
  realization: { toHead: 'triangleOpen', dash: 'dashed' },
  link: { toHead: 'none' },
} as const
export type Plain = keyof typeof plainRelations
const relation = oneBy('kind', [
  record({ ...fields, kind: Schema.Literal('message') }),
  record({
    ...fields,
    kind: Schema.Literals(['association', 'inheritance', ...(Object.keys(plainRelations) as Plain[])]),
  }),
  record({ ...fields, kind: Schema.Literal('er'), start: cardinality, end: cardinality }),
])
export const diagram = record({
  kind: entity,
  x: Schema.Finite,
  y: Schema.Finite,
  participants: Schema.Array(
    record({
      key,
      label: words,
      /** What stands under the name: the members of a class, or the attributes of an entity. */
      members: Schema.optional(Schema.Array(words).check(Schema.isMaxLength(200)).annotate({ readOnly: true })),
    }),
  )
    .check(Schema.isMinLength(1), Schema.isMaxLength(1000))
    .annotate({ readOnly: true }),
  relations: Schema.Array(relation).check(Schema.isMaxLength(1000)).annotate({ readOnly: true }),
})
export type Diagram = typeof diagram.Type
export type Relation = typeof relation.Type
export const invalid = () =>
  refuse('invalid', 'Supply bounded unique participants and compatible relations with distinct endpoints')
