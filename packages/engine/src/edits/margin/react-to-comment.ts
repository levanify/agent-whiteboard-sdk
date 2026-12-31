import { Schema } from 'effect'
import { CommentSaid, commentSaid, commentThere, signed } from '../../drawing/changing/margin-asks.ts'
import { commentPlace } from '../../drawing/changing/margin-changes.ts'
import type { Comment, HasMargin, WritesMargin } from '../../drawing/model/margin.ts'
import { defineEdit, defineInverse, type Inverse, undoWith } from '../../kernel/define/edit.ts'
import { exactly } from '../../kernel/define/exactly.ts'
import { CommentId, PersonId, record, UserText } from '../../kernel/define/ids.ts'
import { mustBe } from '../../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { reactions } from '../../kernel/messages/presence.ts'
import { emoji, reactionsOn } from '../../model/reaction.ts'

/** One reaction of one person to a comment or to one of its replies. */
const step = record({ comment: CommentId, part: CommentId, emoji, by: PersonId, byName: UserText, on: Schema.Boolean })
type Step = typeof step.Type
type Part = Comment | Comment['replies'][number]
const partOf = ({ margin }: Pick<HasMargin, 'margin'>, { comment, part }: Pick<Step, 'comment' | 'part'>) => {
  const on = margin.comments.find(({ id }) => id === comment)
  return [on, ...(on?.replies ?? [])].find((one) => one?.id === part)
}
const mine = (part: Part | undefined, { emoji, by }: Pick<Step, 'emoji' | 'by'>) =>
  part?.reactions?.find((one) => one.emoji === emoji && one.by === by)

function reacted<T extends Part>({ reactions = [], ...rest }: T, { emoji, by, byName, on }: Step) {
  const next = on
    ? [...reactions, { emoji, by, byName }]
    : reactions.filter((one) => one.emoji !== emoji || one.by !== by)
  return next.length === 0 ? rest : { ...rest, reactions: mustBe(reactionsOn, next) }
}
const reacting = Object.freeze({
  version: 1,
  stored: step,
  refuses: ['invalid', 'deleted', 'changed_since'] as const,
  check: (file: HasMargin, edit: Step) => {
    const part = partOf(file, edit)
    if (part === undefined)
      return commentThere(file, edit.comment) ?? refuse('deleted', 'This reply is not there any more')
    const there = mine(part, edit)
    if (edit.on && there !== undefined) return refuse('changed_since', 'You have this reaction on it already')
    if (!edit.on && there?.byName !== edit.byName) return refuse('changed_since', 'This reaction is not there any more')
    return undefined
  },
  touches: (_file: HasMargin, { comment, part, emoji, by }: Step) =>
    [
      { writes: commentPlace(`${comment}/reactions/${part}/${emoji}/${by}`), what: 'content' },
      { uses: commentPlace(part === comment ? comment : `${comment}/${part}`), what: 'existence' },
    ] as const,
  apply: (file: WritesMargin, edit: Step) => {
    const on = file.margin.comments.find(({ id }) => id === edit.comment)
    if (on === undefined) throw new Error('Missing checked comment')
    file.margin.put(
      on.id,
      edit.part === on.id
        ? (reacted(on, edit) as Comment)
        : {
            ...on,
            replies: on.replies.map((one) =>
              one.id === edit.part ? (reacted(one, edit) as Comment['replies'][number]) : one,
            ),
          },
    )
    return undoWith(restoreCommentReaction, { ...edit, on: !edit.on })
  },
})
export const restoreCommentReaction: Inverse<HasMargin, WritesMargin, 'restoreCommentReaction', Step> = defineInverse<
  HasMargin,
  WritesMargin
>()({ ...reacting, name: 'restoreCommentReaction' })

export const reactToComment = defineEdit<HasMargin, WritesMargin>()({
  ...reacting,
  name: 'reactToComment',
  role: 'commenter',
  says: 'Put an emoji on a comment or a reply as your person, or take back the one they put there. One of each emoji per person. It works on a resolved discussion too',
  input: exactly({ comment: CommentSaid, emoji: Schema.Literals(reactions), on: Schema.Boolean }),
  example: { comment: 'm_1', emoji: '👍', on: true },
  resolve: (file, { comment, emoji: chosen, on }, context) => {
    const thread = commentSaid(file, comment),
      who = signed(context)
    if (isRefusal(thread)) return thread
    if (isRefusal(who)) return who
    const part = [thread, ...thread.replies].find(({ id }) => id === comment) ?? thread,
      asked = { comment: thread.id, part: part.id, emoji: mustBe(emoji, chosen), by: who.by },
      there = mine(part, asked)
    if (on === (there !== undefined))
      return refuse('invalid', on ? 'You have this reaction on it already' : 'You have no such reaction on it')
    return mustBe(step, { ...asked, byName: there?.byName ?? who.byName, on })
  },
})
