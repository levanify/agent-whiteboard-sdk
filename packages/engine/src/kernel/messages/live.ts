import { z } from 'zod'
import { Change } from '../changes/change.ts'
import { roles } from '../define/role.ts'
import { listOf, record, told } from '../define/ids.ts'

const SentEdit = record({ edit: z.string().max(60), version: z.number().int().positive(), recorded: z.unknown() })
const turn = z.int().nonnegative()
const person = told({
  id: z.string(),
  name: z.string(),
  colour: z.string(),
  connection: z.string(),
  place: z.string().optional(),
})
export type PersonHere = z.infer<typeof person>

export const FromBrowser = z.discriminatedUnion('kind', [
  record({
    kind: z.literal('hello'),
    id: z.string().max(200),
    draft: z.string().max(200).optional(),
    revision: z.int().nonnegative().optional(),
    connection: z.string().max(200).optional(),
    version: z.string().max(40).optional(),
    ticket: z.string().max(500),
  }),
  record({ kind: z.literal('watch'), version: z.string().max(40).optional(), ticket: z.string().max(500) }),
  record({
    kind: z.literal('change'),
    turn,
    baseRevision: z.int().nonnegative(),
    changeId: z.string().max(100),
    edits: listOf(SentEdit),
    says: z.string().max(100_000).optional(),
  }),
  record({ kind: z.literal('hold'), turn, place: z.string().max(20_000) }),
  record({ kind: z.literal('release'), turn }),
  record({ kind: z.literal('here'), place: z.string().max(20_000) }),
])
export type FromBrowser = z.infer<typeof FromBrowser>

const nowEvery = z.int().positive().optional()
export const FromServer = z.discriminatedUnion('kind', [
  told({
    kind: z.literal('welcome'),
    connection: z.string(),
    revision: z.int(),
    role: z.enum(roles),
    title: z.string(),
    generation: z.string(),
    people: listOf(person),
    missed: listOf(Change).optional(),
    reload: z.boolean(),
    version: z.string().optional(),
    nowEvery,
  }),
  told({ kind: z.literal('changed'), change: Change, yours: turn.optional() }),
  told({
    kind: z.literal('refused'),
    turn,
    refused: z.string(),
    message: z.string(),
    by: z.string().optional(),
    place: z.string().optional(),
  }),
  told({ kind: z.literal('held'), turn }),
  told({ kind: z.literal('holding'), place: z.string(), by: person.optional() }),
  told({ kind: z.literal('people'), people: listOf(person) }),
  told({ kind: z.literal('watching'), nowEvery }),
  told({ kind: z.literal('now'), revision: z.int().optional() }),
  told({ kind: z.literal('files'), workspaces: listOf(z.string()) }),
  told({
    kind: z.literal('closed'),
    why: z.enum(['no_access', 'deleted', 'restored', 'maintenance', 'moved']),
    tooLarge: z.boolean().optional(),
  }),
])
export type FromServer = z.infer<typeof FromServer>
