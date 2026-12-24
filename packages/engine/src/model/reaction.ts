import { z } from 'zod'
import { lastingText, PersonId, record, UserText } from '../kernel/define/ids.ts'

/** Looser than what can be chosen, so that boards still open when the choice is another one. */
export const emoji = lastingText('Emoji', 32, /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\u200d|\ufe0f)+$/u)
export const reaction = record({ emoji, by: PersonId, byName: UserText })
export type Reaction = z.output<typeof reaction>
const key = ({ emoji, by }: Reaction): string => `${emoji} ${by}`
/** One of each emoji for each person, always in the same order. */
export const reactionsOn = z
  .array(reaction)
  .min(1)
  .overwrite((list) => list.toSorted((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0)))
  .refine((list) => new Set(list.map(key)).size === list.length, 'One of each emoji for each person')
  .readonly()
