import { Schema } from 'effect'
import { ChangeId, listOf, Revision, told } from '../define/ids.ts'
import { Touch } from '../define/place.ts'

export const StoredEdit = told({
  edit: Schema.String,
  version: Schema.Int.check(Schema.isGreaterThan(0)),
  recorded: Schema.Unknown,
})
export type StoredEdit = typeof StoredEdit.Type

export const Recorded = told({
  edits: listOf(StoredEdit),
  undo: listOf(StoredEdit),
  touched: listOf(Touch),
  results: Schema.optional(Schema.Unknown),
  resultsBefore: Schema.optional(Schema.Unknown),
  moved: Schema.Natural,
})
export type Recorded = typeof Recorded.Type

export const via = ['web', 'host_view', 'agent', 'merge', 'system'] as const
export const Change = told({
  id: ChangeId,
  revision: Revision,
  changeId: Schema.String,
  by: Schema.String,
  byName: Schema.String,
  via: Schema.Literals(via),
  session: Schema.String,
  at: Schema.String,
  undoes: listOf(ChangeId),
  says: Schema.String,
  recorded: Recorded,
})
export type Change = typeof Change.Type
