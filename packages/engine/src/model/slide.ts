import { z } from 'zod'
import { lastingNumber, lastingText } from '../kernel/define/ids.ts'

/** Where a frame comes among the slides. */
export const slideOrder = lastingNumber('SlideOrder').refine((n) => Number.isInteger(n) && n > 0 && n <= 1_000_000)
export const speakerNotes = lastingText('SpeakerNotes', 10_000, /\S/)
/** What a frame keeps for presenting. */
export const slideFields = {
  slide: slideOrder.optional(),
  speakerNotes: speakerNotes.optional(),
  staged: z.literal(true).optional(),
}
