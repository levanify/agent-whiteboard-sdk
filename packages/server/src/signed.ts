import {
  type BoardReader,
  type Frame,
  type Member,
  mentionsIn,
  type Refusal,
  type Role,
  refuse,
  type StoredEdit,
} from '@agent-whiteboard/engine'
import { z } from 'zod'

const written = z.looseObject({ by: z.string(), byName: z.string() })
const part = z.looseObject({ comment: z.string(), part: z.string() })
const mentioning = z.looseObject({
  text: z.string(),
  mentions: z.array(z.object({ id: z.string(), name: z.string() })),
})
const owner = z.string().nullable()
const note = z.looseObject({
  kind: z.literal('note'),
  before: z.looseObject({ owner }),
  after: z.looseObject({ owner }),
})
const reaction = z.looseObject({ emoji: z.string(), by: z.string(), byName: z.string() })
const signature = z.union([
  z.looseObject({ id: z.string(), noteOwner: z.string() }),
  z.looseObject({ id: z.string(), reactions: z.array(z.unknown()) }),
])
const reacted = z.looseObject({ by: z.string(), byName: z.string(), on: z.boolean() })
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
    if (signature.safeParse(one).success) found.push(one as Record<string, unknown>)
    for (const [name, value] of Object.entries(one)) if (name !== 'gone' && value !== undefined) rest.push(value)
  }
  return found
}
/** A frame can keep the names it has on the board already. Any new one has to be of the person who sends it. */
function namesAnother(board: BoardReader, frame: Record<string, unknown>, me: Me): boolean {
  const { id, noteOwner = me.id, reactions = [] } = frame,
    now = board.frames.get(id as Frame['id'])
  if (noteOwner !== me.id && noteOwner !== now?.noteOwner) return true
  return z
    .array(reaction)
    .catch([])
    .parse(reactions)
    .some(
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
      const { success, data } = written.safeParse(recorded)
      if (!success || data.by !== me.id || data.byName !== me.name) return others()
    }
    if (edit === 'reactToFrame' || edit === 'reactToComment') {
      const { success, data } = reacted.safeParse(recorded)
      // Somebody with a new name still takes back what the old one put there.
      if (!success || data.by !== me.id || (data.on && data.byName !== me.name)) return others()
    }
    if (edit === 'editComment' || (edit === 'deleteComment' && role !== 'owner')) {
      const { success, data } = part.safeParse(recorded)
      const comment = success ? board.margin.comments.find((one) => one.id === data.comment) : undefined
      const words = [comment, ...(comment?.replies ?? [])].find((one) => one?.id === data?.part)
      if (words !== undefined && words.by !== me.id)
        return refuse('not_allowed', `${words.byName} wrote this comment. Only they can change it`)
    }
    const named = mentioning.safeParse(recorded).data
    if (named !== undefined) {
      const there = mentionsIn(named.text, members).flatMap(({ people }) => people)
      if (!named.mentions.every(({ id, name }) => there.some((one) => one.id === id && one.name === name)))
        return refuse('not_allowed', 'Only people who can open this board can be mentioned')
    }
    const claim = note.safeParse(recorded).data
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
