import { z } from 'zod'
import { Change, StoredEdit } from '../changes/change.ts'
import { listOf, record, told } from '../define/ids.ts'
import { roles } from '../define/role.ts'

const person = told({ id: z.string(), name: z.string(), connection: z.string(), place: z.string().optional() })
export type PersonHere = z.infer<typeof person>

/** What a browser sends for one change of its own. */
export const SentChange = record({
  changeId: z.string().min(8).max(100),
  baseRevision: z.int().nonnegative(),
  connection: z.string().max(100),
  says: z.string().max(300),
  edits: listOf(StoredEdit).refine((edits) => edits.length > 0 && edits.length <= 1_000),
})
export type SentChange = z.infer<typeof SentChange>
export const SentUndo = record({
  changeId: z.string().min(8).max(100),
  connection: z.string().max(100),
  undoes: z.string().max(100),
})
export type SentUndo = z.infer<typeof SentUndo>

/** What everybody who has the board open is told. */
export const LiveEvent = z.discriminatedUnion('kind', [
  told({ kind: z.literal('changed'), change: Change }),
  told({ kind: z.literal('people'), people: listOf(person) }),
  told({ kind: z.literal('board'), title: z.string(), role: z.enum(roles) }),
  told({ kind: z.literal('closed'), why: z.enum(['no_access', 'deleted']) }),
])
export type LiveEvent = z.infer<typeof LiveEvent>
export { Change }
