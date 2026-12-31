import { Result, Schema } from 'effect'
import { signed } from '../../drawing/changing/margin-asks.ts'
import { defineEdit, defineInverse, type Inverse, undoWith } from '../../kernel/define/edit.ts'
import { exactly } from '../../kernel/define/exactly.ts'
import { PersonId, record, UserText } from '../../kernel/define/ids.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { placeFrom } from '../../kernel/define/place.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { reactions } from '../../kernel/messages/presence.ts'
import { type Board, type BoardReader, frame } from '../../model/frame.ts'
import { emoji } from '../../model/reaction.ts'
import { objectId } from '../../model/spatial-index.ts'

/** One reaction of one person. Nobody else's can be named in it, so undoing it leaves theirs alone. */
const step = record({ id: objectId, emoji, by: PersonId, byName: UserText, on: Schema.Boolean })
type Step = typeof step.Type
const mine = (state: BoardReader, { id, emoji, by }: Pick<Step, 'id' | 'emoji' | 'by'>) =>
  state.frames.get(id)?.reactions?.find((one) => one.emoji === emoji && one.by === by)

const reacting = Object.freeze({
  version: 1,
  stored: step,
  refuses: ['invalid', 'deleted', 'locked', 'changed_since'] as const,
  check: (state: BoardReader, edit: Step) => {
    if (state.template !== undefined) return refuse('locked', 'Make an editable copy of this template first')
    if (!state.frames.has(edit.id)) return refuse('deleted', 'Choose an existing frame')
    const there = mine(state, edit)
    if (edit.on && there !== undefined) return refuse('changed_since', 'You have this reaction on it already')
    if (!edit.on && there?.byName !== edit.byName) return refuse('changed_since', 'This reaction is not there any more')
    return undefined
  },
  touches: (_state: BoardReader, { id, emoji, by }: Step) =>
    [
      { writes: placeFrom(`${id}/reactions/${emoji}/${by}`), what: 'content' },
      { uses: placeFrom(id), what: 'existence' },
    ] as const,
  apply: (state: Board, edit: Step) => {
    const item = state.frames.get(edit.id)
    if (item === undefined) throw new Error('Missing checked frame')
    const { reactions = [], ...rest } = item,
      { emoji, by, byName } = edit
    const next = edit.on
      ? [...reactions, { emoji, by, byName }]
      : reactions.filter((one) => one.emoji !== emoji || one.by !== by)
    state.put(mustBe(frame, next.length === 0 ? rest : { ...rest, reactions: next }))
    return undoWith(restoreReaction, { ...edit, on: !edit.on })
  },
})
export const restoreReaction: Inverse<BoardReader, Board, 'restoreReaction', Step> = defineInverse<
  BoardReader,
  Board
>()({ ...reacting, name: 'restoreReaction' })

export const reactToFrame = defineEdit<BoardReader, Board>()({
  ...reacting,
  name: 'reactToFrame',
  role: 'commenter',
  says: 'Put an emoji on a frame as your person, or take back the one they put there. One of each emoji per person',
  input: exactly({ id: Schema.String, emoji: Schema.Literals(reactions), on: Schema.Boolean }),
  example: { id: 'b_1', emoji: '👍', on: true },
  resolve: (state, { id: key, emoji: chosen, on }, context) => {
    const id = readAs(objectId, key),
      who = signed(context)
    if (Result.isFailure(id)) return refuse('invalid', 'Supply a frame ID')
    if (isRefusal(who)) return who
    const asked = { id: id.success, emoji: mustBe(emoji, chosen), by: who.by },
      there = mine(state, asked)
    if (state.frames.has(id.success) && on === (there !== undefined))
      return refuse('invalid', on ? 'You have this reaction on it already' : 'You have no such reaction on it')
    return mustBe(step, { ...asked, byName: there?.byName ?? who.byName, on })
  },
})
