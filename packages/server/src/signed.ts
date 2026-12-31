import {
  type BoardReader,
  type Frame,
  ifReads,
  loosely,
  type Member,
  mentionsIn,
  mustBe,
  orElse,
  type Refusal,
  type Role,
  readAs,
  refuse,
  type StoredEdit,
} from '@agent-whiteboard/engine'
import { Result, Schema } from 'effect'

const written = loosely({ by: Schema.String, byName: Schema.String })
const part = loosely({ comment: Schema.String, part: Schema.String })
const mentioning = loosely({
  text: Schema.String,
  mentions: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
})
const owner = Schema.NullOr(Schema.String)
const note = loosely({
  kind: Schema.Literal('note'),
  before: loosely({ owner }),
  after: loosely({ owner }),
})
const reaction = loosely({ emoji: Schema.String, by: Schema.String, byName: Schema.String })
const signature = Schema.Union([
  loosely({ id: Schema.String, noteOwner: Schema.String }),
  loosely({ id: Schema.String, reactions: Schema.Array(Schema.Unknown) }),
])
const reacted = loosely({ by: Schema.String, byName: Schema.String, on: Schema.Boolean })
interface Me {
  readonly id: string
  readonly name: string
}
const others = (): Refusal => refuse('not_allowed', 'This would be signed with the name of somebody else')

/** All frames in an edit that name people, however deep they are in it. Those that go away may name anybody. */
function framesNaming(recorded: unknown): readonly Record<string, unknown>[] {
  const found: Record<string, unknown>[] = [],
    rest = [recorded]
  for (let one = rest.pop(); one !== undefined; one = rest.pop()) {
    if (typeof one !== 'object' || one === null) continue
    if (Result.isSuccess(readAs(signature, one))) found.push(one as Record<string, unknown>)
    for (const [name, value] of Object.entries(one)) if (name !== 'gone' && value !== undefined) rest.push(value)
  }
  return found
}
/** A frame can keep the names it has on the board already. Any new one has to be of the person who sends it. */
function namesAnother(board: BoardReader, frame: Record<string, unknown>, me: Me): boolean {
  const { id, noteOwner = me.id, reactions = [] } = frame,
    now = board.frames.get(id as Frame['id'])
  if (noteOwner !== me.id && noteOwner !== now?.noteOwner) return true
  return mustBe(orElse(Schema.Array(reaction), []), reactions).some(
    ({ emoji, by, byName }) =>
      (by !== me.id || byName !== me.name) &&
      now?.reactions?.some((one) => one.emoji === emoji && one.by === by && one.byName === byName) !== true,
  )
}

/** A browser works its edits out by itself, so the names it puts in them have to be checked. */
export function signedByAnother(
  board: BoardReader,
  edits: readonly StoredEdit[],
  me: Me,
  role: Role,
  members: readonly Member[],
): Refusal | undefined {
  for (const { edit, recorded } of edits) {
    if (edit === 'addComment' || edit === 'replyToComment') {
      const data = ifReads(written, recorded)
      if (data === undefined || data.by !== me.id || data.byName !== me.name) return others()
    }
    if (edit === 'reactToFrame' || edit === 'reactToComment') {
      const data = ifReads(reacted, recorded)
      // Somebody with a new name still takes back what the old one put there.
      if (data === undefined || data.by !== me.id || (data.on && data.byName !== me.name)) return others()
    }
    if (edit === 'editComment' || (edit === 'deleteComment' && role !== 'owner')) {
      const data = ifReads(part, recorded)
      const comment = data ? board.margin.comments.find((one) => one.id === data.comment) : undefined
      const words = [comment, ...(comment?.replies ?? [])].find((one) => one?.id === data?.part)
      if (words !== undefined && words.by !== me.id)
        return refuse('not_allowed', `${words.byName} wrote this comment. Only they can change it`)
    }
    const named = ifReads(mentioning, recorded)
    if (named !== undefined) {
      const there = mentionsIn(named.text, members).flatMap(({ people }) => people)
      if (!named.mentions.every(({ id, name }) => there.some((one) => one.id === id && one.name === name)))
        return refuse('not_allowed', 'Only people who can open this board can be mentioned')
    }
    const claim = ifReads(note, recorded)
    if (claim !== undefined && claim.before.owner !== claim.after.owner) {
      const mine = claim.after.owner === me.id || (claim.after.owner === null && claim.before.owner === me.id)
      if (!mine) return others()
    }
    // What is deleted may well be somebody else's.
    if (edit !== 'deleteFrame' && framesNaming(recorded).some((frame) => namesAnother(board, frame, me)))
      return others()
  }
  return undefined
}
