import { z } from 'zod'
import { record } from '../kernel/define/ids.ts'
import { refuse } from '../kernel/define/refusal.ts'
import { cardinality, entity } from './semantic.ts'

const key = z
  .string()
  .regex(/^[a-zA-Z_][a-zA-Z_0-9-]*$/)
  .max(256)
const text = z.string().max(32767),
  words = text.regex(/\S/)
const fields = {
  from: key,
  to: key,
  label: text.default(''),
  dash: z.literal('dashed').optional(),
  counts: z.object({ from: words.optional(), to: words.optional() }).strict().optional(),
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
const relation = z.discriminatedUnion('kind', [
  record({ ...fields, kind: z.literal('message') }),
  record({ ...fields, kind: z.enum(['association', 'inheritance', ...(Object.keys(plainRelations) as Plain[])]) }),
  record({ ...fields, kind: z.literal('er'), start: cardinality, end: cardinality }),
])
export const diagram = record({
  kind: entity,
  x: z.number(),
  y: z.number(),
  participants: z
    .array(
      record({
        key,
        label: words,
        /** What stands under the name: the members of a class, or the attributes of an entity. */
        members: z.array(words).max(200).readonly().optional(),
      }),
    )
    .min(1)
    .max(1000)
    .readonly(),
  relations: z.array(relation).max(1000).readonly(),
})
export type Diagram = z.output<typeof diagram>
export type Relation = z.output<typeof relation>
export const invalid = () =>
  refuse('invalid', 'Supply bounded unique participants and compatible relations with distinct endpoints')
