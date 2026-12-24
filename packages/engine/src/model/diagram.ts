import { z } from 'zod'
import type { Context } from '../kernel/define/edit.ts'
import { record } from '../kernel/define/ids.ts'
import { refuse } from '../kernel/define/refusal.ts'
import { imported } from './flow.ts'
import { distance } from './frame.ts'
import { cardinality, entity } from './semantic.ts'

const key = z
  .string()
  .regex(/^[a-zA-Z_][a-zA-Z_0-9]*$/)
  .max(256)
const fields = Object.freeze({ from: key, to: key, label: z.string().max(32767) })
const relation = z.discriminatedUnion('kind', [
  record({ ...fields, kind: z.literal('message') }),
  record({ ...fields, kind: z.literal('association') }),
  record({ ...fields, kind: z.literal('inheritance') }),
  record({ ...fields, kind: z.literal('er'), start: cardinality, end: cardinality }),
])
export const diagram = record({
  kind: entity,
  x: z.number(),
  y: z.number(),
  participants: z
    .array(record({ key, label: z.string().max(32767).regex(/\S/) }))
    .min(1)
    .max(1000)
    .readonly(),
  relations: z.array(relation).max(1000).readonly(),
})
type Relation = z.output<typeof relation>
const invalid = () =>
  refuse('invalid', 'Supply bounded unique participants and compatible relations with distinct endpoints')
const unsupported = () => refuse('unsupported', 'Use class associations, inheritance or directed ER cardinalities')
const ends = Object.freeze({ '||': 'one', '|o': 'zeroOrOne', '}|': 'oneOrMany', '}o': 'zeroOrMany' } as const)
const start = z.enum(['||', '|o', '}|', '}o'])
const end = z.enum(['||', 'o|', '|{', 'o{'])
const other = Object.freeze({ '||': 'one', 'o|': 'zeroOrOne', '|{': 'oneOrMany', 'o{': 'zeroOrMany' } as const)

function er(line: string): Relation | undefined {
  const parts = /^(\w+)\s+([|o}]{2})--([|o{]{2})\s+(\w+)\s*:\s*(.+)$/.exec(line)
  if (parts === null) return undefined
  const first = start.safeParse(parts[2]),
    second = end.safeParse(parts[3])
  const from = parts[1],
    to = parts[4],
    label = parts[5]
  if (!first.success || !second.success || from === undefined || to === undefined || label === undefined)
    return undefined
  return { from, to, label, kind: 'er', start: ends[first.data], end: other[second.data] }
}

function uml(line: string): Relation | undefined {
  const parts = /^(\w+)\s*(<\|--|--\|>|-->)\s*(\w+)(?:\s*:\s*(.+))?$/.exec(line)
  const a = parts?.[1],
    b = parts?.[3]
  if (a === undefined || b === undefined || parts === null) return undefined
  const reverse = parts[2] === '<|--'
  return {
    from: reverse ? b : a,
    to: reverse ? a : b,
    label: parts[4] ?? '',
    kind: parts[2] === '-->' ? 'association' : 'inheritance',
  }
}

export function parseDiagram(source: string, x: number, y: number, context: Context) {
  const lines = source
    .split(/[;\r\n]/)
    .map((s) => s.trim())
    .filter((s) => s !== '')
  const header = lines.shift()
  if (header !== 'classDiagram' && header !== 'erDiagram') return unsupported()
  const kind = header === 'classDiagram' ? 'class' : 'er'
  const keys = new Set<string>(),
    relations: Relation[] = []
  for (const line of lines) {
    const declaration = kind === 'class' ? /^class\s+(\w+)$/.exec(line)?.[1] : undefined
    if (declaration !== undefined) keys.add(declaration)
    else {
      const link = kind === 'class' ? uml(line) : er(line)
      if (link === undefined) return unsupported()
      if (line.includes('<|--')) keys.add(link.to)
      keys.add(link.from)
      keys.add(link.to)
      relations.push(link)
    }
    if (keys.size > 1000 || relations.length > 1000) return invalid()
  }
  const parsed = diagram.safeParse({
    x,
    y,
    kind,
    participants: Array.from(keys, (key) => ({ key, label: key })),
    relations,
  })
  return parsed.success ? makeDiagram(parsed.data, context) : invalid()
}

export function makeDiagram(input: z.output<typeof diagram>, context: Context) {
  const { participants, relations, kind, x, y } = input
  const index = new Map(participants.map((p, i) => [p.key, i]))
  if (
    index.size !== participants.length ||
    !distance.safeParse(x).success ||
    !distance.safeParse(y).success ||
    !distance.safeParse(x + (participants.length - 1) * 240).success
  )
    return invalid()
  for (const link of relations) {
    const expected = link.kind === 'er' ? 'er' : link.kind === 'message' ? 'sequence' : 'class'
    if (expected !== kind || link.from === link.to || !index.has(link.from) || !index.has(link.to)) return invalid()
  }
  const next = (prefix: string) => prefix + context.ids.next().replace(/[^a-zA-Z0-9]/g, '')
  const ids = new Map(participants.map((p) => [p.key, next('b_')]))
  const frames = participants.map((p, i) => ({
    id: ids.get(p.key),
    entity: kind,
    parent: null,
    x: x + i * 240,
    y,
    label: p.label,
    locked: false,
    clip: false,
    width: 160,
    height: kind === 'sequence' ? 80 + 36 * relations.length : 80,
  }))
  const edges = relations.map((link, order) => {
    const forward = (index.get(link.from) ?? 0) < (index.get(link.to) ?? 0)
    const semantic =
      link.kind === 'message'
        ? { kind: link.kind, order }
        : link.kind === 'er'
          ? { kind: link.kind, from: link.start, to: link.end }
          : { kind: link.kind }
    return {
      id: next('e_'),
      label: link.label,
      semantic,
      from: { id: ids.get(link.from), side: forward ? 'right' : 'left' },
      to: { id: ids.get(link.to), side: forward ? 'left' : 'right' },
    }
  })
  const result = imported.safeParse({ insert: true, frames, edges })
  return result.success ? result.data : invalid()
}
