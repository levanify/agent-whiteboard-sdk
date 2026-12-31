import { Schema } from 'effect'
import { Change, StoredEdit } from '../changes/change.ts'
import { isUpTo } from '../define/formats.ts'
import { listOf, record, told } from '../define/ids.ts'
import { oneBy } from '../define/one-by.ts'
import { roles } from '../define/role.ts'
import { Meeting } from './meeting.ts'
import { Members, Moved, PersonHere, Reacted } from './presence.ts'

/** What a browser sends for one change of its own. */
export const SentChange = record({
  changeId: Schema.String.check(Schema.isMinCodePoints(8), isUpTo(100)),
  baseRevision: Schema.Natural,
  connection: Schema.String.check(isUpTo(100)),
  says: Schema.String.check(isUpTo(300)),
  edits: listOf(StoredEdit).check(Schema.makeFilter((edits) => edits.length > 0 && edits.length <= 1_000)),
})
export type SentChange = typeof SentChange.Type
export const SentUndo = record({
  changeId: Schema.String.check(Schema.isMinCodePoints(8), isUpTo(100)),
  connection: Schema.String.check(isUpTo(100)),
  undoes: Schema.String.check(isUpTo(100)),
})
export type SentUndo = typeof SentUndo.Type

/** What everybody who has the board open is told. */
export const LiveEvent = oneBy('kind', [
  told({ kind: Schema.Literal('changed'), change: Change }),
  /** The first thing said on a line: the name this window has for others. */
  told({ kind: Schema.Literal('joined'), connection: Schema.String }),
  told({ kind: Schema.Literal('people'), people: listOf(PersonHere) }),
  told({ kind: Schema.Literal('moved'), moved: listOf(Moved) }),
  told({ kind: Schema.Literal('reacted'), reacted: Reacted }),
  /** Somebody asks everybody to look at what they see. */
  told({ kind: Schema.Literal('gathered'), connection: Schema.String, name: Schema.String }),
  /** Who can open the board, and so who can be mentioned. */
  told({ kind: Schema.Literal('members'), members: Members }),
  told({ kind: Schema.Literal('meeting'), meeting: Meeting }),
  told({ kind: Schema.Literal('board'), title: Schema.String, role: Schema.Literals(roles) }),
  told({
    kind: Schema.Literal('closed'),
    why: Schema.Literals(['no_access', 'deleted', 'signed_out', 'too_many_windows']),
  }),
])
export type LiveEvent = typeof LiveEvent.Type
export { Change }
