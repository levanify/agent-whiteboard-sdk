import { type BoardReader, type Refusal, type Role, refuse, type StoredEdit } from '@agent-whiteboard/engine'
import { z } from 'zod'

const written = z.looseObject({ by: z.string(), byName: z.string() })
const part = z.looseObject({ comment: z.string(), part: z.string() })
const owner = z.string().nullable()
const note = z.looseObject({
  kind: z.literal('note'),
  before: z.looseObject({ owner }),
  after: z.looseObject({ owner }),
})
const signature = z.looseObject({ id: z.string(), noteOwner: z.string() })
const others = (): Refusal => refuse('not_allowed', 'This would be signed with the name of somebody else')

/** The names on all notes in an edit, however deep they are in it. */
function owners(recorded: unknown): readonly z.output<typeof signature>[] {
  const found: z.output<typeof signature>[] = [],
    rest = [recorded]
  for (let one = rest.pop(); one !== undefined; one = rest.pop()) {
    if (typeof one !== 'object' || one === null) continue
    const { data } = signature.safeParse(one)
    if (data !== undefined) found.push(data)
    for (const value of Object.values(one)) if (value !== undefined) rest.push(value)
  }
  return found
}

/** A browser works its edits out by itself, so the names it puts in them have to be checked. */
export function signedByAnother(
  board: BoardReader,
  edits: readonly StoredEdit[],
  me: { readonly id: string; readonly name: string },
  role: Role,
): Refusal | undefined {
  for (const { edit, recorded } of edits) {
    if (edit === 'addComment' || edit === 'replyToComment') {
      const { success, data } = written.safeParse(recorded)
      if (!success || data.by !== me.id || data.byName !== me.name) return others()
    }
    if (edit === 'editComment' || (edit === 'deleteComment' && role !== 'owner')) {
      const { success, data } = part.safeParse(recorded)
      const comment = success ? board.margin.comments.find((one) => one.id === data.comment) : undefined
      const words = [comment, ...(comment?.replies ?? [])].find((one) => one?.id === data?.part)
      if (words !== undefined && words.by !== me.id)
        return refuse('not_allowed', `${words.byName} wrote this comment. Only they can change it`)
    }
    const claim = note.safeParse(recorded).data
    if (claim !== undefined && claim.before.owner !== claim.after.owner) {
      const mine = claim.after.owner === me.id || (claim.after.owner === null && claim.before.owner === me.id)
      if (!mine) return others()
    }
    // What is deleted may well be somebody else's.
    if (edit !== 'deleteFrame' && owners(recorded).some(({ noteOwner }) => noteOwner !== me.id)) return others()
  }
  return undefined
}
