import { z } from 'zod'
import { lastingNumber, lastingText, record } from '../kernel/define/ids.ts'

export const degrees = lastingNumber('FaceDegrees').refine((n) => Math.abs(n) <= 360)
const colour = lastingText('Colour', 7, /^#[0-9a-fA-F]{6}$/)
const size = lastingNumber('FontSize').refine((n) => n > 0 && n <= 1000)
export const preset = z.enum(['rect', 'diamond', 'note'])
export const style = record({
  preset,
  fill: colour,
  colour,
  size,
  degrees: degrees.optional(),
  bold: z.boolean(),
  italic: z.boolean(),
})
