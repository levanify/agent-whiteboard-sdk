import { Schema } from 'effect'
import { isCalendarDate } from '../kernel/define/formats.ts'
import { lastingText, record } from '../kernel/define/ids.ts'

const wellFormed = (text: string): boolean => text.isWellFormed()
const isDay = Schema.is(Schema.String.check(isCalendarDate))
const day = lastingText('CardDate', 10).check(Schema.makeFilter((value) => isDay(value)))
/** The frame's label is the title and its tags are those of the card. In a kanban the column is the status, so the card holds none. */
export const card = record({
  description: Schema.optional(lastingText('CardDescription', 10_000).check(Schema.makeFilter(wellFormed))),
  status: Schema.optional(lastingText('CardStatus', 100, /\S/).check(Schema.makeFilter(wellFormed))),
  person: Schema.optional(lastingText('CardPerson', 200, /\S/).check(Schema.makeFilter(wellFormed))),
  due: Schema.optional(day),
})
export type Card = typeof card.Type
