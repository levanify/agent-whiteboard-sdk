import { z } from 'zod'
import { lastingText, record } from '../kernel/define/ids.ts'

const wellFormed = (text: string): boolean => text.isWellFormed()
const day = lastingText('CardDate', 10).refine((value) => z.string().date().safeParse(value).success)
/** The frame's label is the title and its tags are those of the card. In a kanban the column is the status, so the card holds none. */
export const card = record({
  description: lastingText('CardDescription', 10_000).refine(wellFormed).optional(),
  status: lastingText('CardStatus', 100, /\S/).refine(wellFormed).optional(),
  person: lastingText('CardPerson', 200, /\S/).refine(wellFormed).optional(),
  due: day.optional(),
})
export type Card = z.output<typeof card>
