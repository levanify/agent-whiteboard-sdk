import { z } from 'zod'
import { listOf, told, ChangeId, RequestId, Revision } from '../define/ids.ts'
import { Touch } from '../define/place.ts'

export const StoredEdit = told({ edit: z.string(), version: z.number().int().positive(), recorded: z.unknown() })
export type StoredEdit = z.infer<typeof StoredEdit>

export const Recorded = told({
  edits: listOf(StoredEdit),
  undo: listOf(StoredEdit),
  touched: listOf(Touch),
  results: z.unknown().optional(),
  resultsBefore: z.unknown().optional(),
  moved: z.number().int().nonnegative(),
})
export type Recorded = z.infer<typeof Recorded>

export const via = ['web', 'host_view', 'agent', 'merge', 'system'] as const
export const Change = told({
  id: ChangeId,
  revision: Revision,
  changeId: z.string(),
  by: z.string(),
  byName: z.string(),
  via: z.enum(via),
  session: z.string(),
  at: z.string(),
  requestId: RequestId,
  undoes: listOf(ChangeId),
  says: z.string(),
  recorded: Recorded,
})
export type Change = z.infer<typeof Change>
