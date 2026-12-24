import { z } from 'zod'
import { lastingText, record } from '../kernel/define/ids.ts'
import type { Frame } from './frame.ts'
import { objectId } from './spatial-index.ts'

/** What a frame shows, for people who listen to the board and for agents. A picture keeps its own with the picture. */
export const altText = lastingText('AlternativeText', 2000, /\S/)

export const mostValues = 20
export const valueName = lastingText('ValueName', 60, /^[A-Za-z][A-Za-z0-9_.:-]*$/)
const valueText = lastingText('ValueText', 1000)
const named = record({ name: valueName, value: valueText })
export type NamedValue = z.output<typeof named>
/** What programs keep on a frame, such as its ID in another system. Always in the order of the names. */
export const frameData = z
  .array(named)
  .min(1)
  .max(mostValues)
  .overwrite((list) => list.toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)))
  .refine((list) => new Set(list.map(({ name }) => name)).size === list.length, 'Name each value once')
  .readonly()

/** Null stands for a frame without a description, and for a name that is not on it. */
export const redescribe = record({
  kind: z.literal('alt'),
  id: objectId,
  before: altText.nullable(),
  after: altText.nullable(),
})
export const revalue = record({
  kind: z.literal('data'),
  id: objectId,
  steps: z
    .array(record({ name: valueName, before: valueText.nullable(), after: valueText.nullable() }))
    .min(1)
    .max(2 * mostValues)
    .refine((list) => new Set(list.map(({ name }) => name)).size === list.length, 'Name each value once')
    .readonly(),
})
export const altOf = ({ artwork, alt }: Pick<Frame, 'artwork' | 'alt'>) =>
  artwork?.kind === 'picture' ? artwork.alt : alt
export const valueOn = ({ data }: Pick<Frame, 'data'>, name: string) =>
  data?.find((one) => one.name === name)?.value ?? null
/** The values of a frame after a change to some of them. */
export function valuesAfter({ data = [] }: Pick<Frame, 'data'>, { steps }: z.output<typeof revalue>) {
  const next = new Map<string, string>(data.map(({ name, value }) => [name, value]))
  for (const { name, after } of steps)
    if (after === null) next.delete(name)
    else next.set(name, after)
  return [...next].map(([name, value]) => ({ name, value }))
}
