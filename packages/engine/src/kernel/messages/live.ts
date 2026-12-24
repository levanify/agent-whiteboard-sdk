import { z } from 'zod'
import { Change, StoredEdit } from '../changes/change.ts'
import { listOf, record, told } from '../define/ids.ts'
import { roles } from '../define/role.ts'
import { Meeting } from './meeting.ts'
import { Members, Moved, PersonHere, Reacted } from './presence.ts'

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
  /** The first thing said on a line: the name this window has for others. */
  told({ kind: z.literal('joined'), connection: z.string() }),
  told({ kind: z.literal('people'), people: listOf(PersonHere) }),
  told({ kind: z.literal('moved'), moved: listOf(Moved) }),
  told({ kind: z.literal('reacted'), reacted: Reacted }),
  /** Somebody asks everybody to look at what they see. */
  told({ kind: z.literal('gathered'), connection: z.string(), name: z.string() }),
  /** Who can open the board, and so who can be mentioned. */
  told({ kind: z.literal('members'), members: Members }),
  told({ kind: z.literal('meeting'), meeting: Meeting }),
  told({ kind: z.literal('board'), title: z.string(), role: z.enum(roles) }),
  told({ kind: z.literal('closed'), why: z.enum(['no_access', 'deleted', 'signed_out', 'too_many_windows']) }),
])
export type LiveEvent = z.infer<typeof LiveEvent>
export { Change }
