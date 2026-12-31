import { Schema } from 'effect'
import { lastingText, PersonId, record, UserText } from '../kernel/define/ids.ts'
import { rewritten } from '../kernel/define/rewriting.ts'

/** Looser than what can be chosen, so that boards still open when the choice is another one. */
export const emoji = lastingText('Emoji', 32, /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\u200d|\ufe0f)+$/u)
export const reaction = record({ emoji, by: PersonId, byName: UserText })
export type Reaction = typeof reaction.Type
const key = ({ emoji, by }: Reaction): string => `${emoji} ${by}`
/** One of each emoji for each person, always in the same order. */
export const reactionsOn = rewritten(Schema.Array(reaction).check(Schema.isMinLength(1)), (list) =>
  list.toSorted((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0)),
)
  .check(
    Schema.makeFilter((list) => new Set(list.map(key)).size === list.length, {
      message: 'One of each emoji for each person',
    }),
  )
  .annotate({ readOnly: true })
