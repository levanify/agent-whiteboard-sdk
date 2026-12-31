import { Schema } from 'effect'
import { lastingNumber, lastingText } from '../kernel/define/ids.ts'

/** Where a frame comes among the slides. */
export const slideOrder = lastingNumber('SlideOrder').check(
  Schema.makeFilter((n) => Number.isInteger(n) && n > 0 && n <= 1_000_000),
)
export const speakerNotes = lastingText('SpeakerNotes', 10_000, /\S/)
/** What a frame keeps for presenting. */
export const slideFields = {
  slide: Schema.optional(slideOrder),
  speakerNotes: Schema.optional(speakerNotes),
  staged: Schema.optional(Schema.Literal(true)),
}
