import { refuse, type BoardReader, type Refusal, type Role, type StoredEdit } from '@agent-whiteboard/engine'
import { z } from 'zod'

const written = z.looseObject({ by: z.string(), byName: z.string() })
const part = z.looseObject({ comment: z.string(), part: z.string() })
const owner = z.string().nullable()
const note = z.looseObject({
  kind: z.literal('note'),
  before: z.looseObject({ owner }),
  after: z.looseObject({ owner }),
})
const made = z.looseObject({ item: z.looseObject({ noteOwner: z.string().optional() }) })
const others = (): Refusal => refuse('not_allowed', 'This would be signed with the name of somebody else')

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
    const madeFor = made.safeParse(recorded).data?.item.noteOwner
    if (madeFor !== undefined && madeFor !== me.id) return others()
  }
  return undefined
}
