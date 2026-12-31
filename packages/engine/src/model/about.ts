import { Schema } from 'effect'
import { lastingText, record } from '../kernel/define/ids.ts'
import { rewritten } from '../kernel/define/rewriting.ts'
import type { Frame } from './frame.ts'
import { objectId } from './spatial-index.ts'

/** What a frame shows, for people who listen to the board and for agents. A picture keeps its own with the picture. */
export const altText = lastingText('AlternativeText', 2000, /\S/)

export const mostValues = 20
export const valueName = lastingText('ValueName', 60, /^[A-Za-z][A-Za-z0-9_.:-]*$/)
const valueText = lastingText('ValueText', 1000)
const named = record({ name: valueName, value: valueText })
export type NamedValue = typeof named.Type
/** What programs keep on a frame, such as its ID in another system. Always in the order of the names. */
export const frameData = rewritten(
  Schema.Array(named).check(Schema.isMinLength(1), Schema.isMaxLength(mostValues)),
  (list) => list.toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
)
  .check(
    Schema.makeFilter((list) => new Set(list.map(({ name }) => name)).size === list.length, {
      message: 'Name each value once',
    }),
  )
  .annotate({ readOnly: true })

/** Null stands for a frame without a description, and for a name that is not on it. */
export const redescribe = record({
  kind: Schema.Literal('alt'),
  id: objectId,
  before: Schema.NullOr(altText),
  after: Schema.NullOr(altText),
})
export const revalue = record({
  kind: Schema.Literal('data'),
  id: objectId,
  steps: Schema.Array(record({ name: valueName, before: Schema.NullOr(valueText), after: Schema.NullOr(valueText) }))
    .check(
      Schema.isMinLength(1),
      Schema.isMaxLength(2 * mostValues),
      Schema.makeFilter((list) => new Set(list.map(({ name }) => name)).size === list.length, {
        message: 'Name each value once',
      }),
    )
    .annotate({ readOnly: true }),
})
export const altOf = ({ artwork, alt }: Pick<Frame, 'artwork' | 'alt'>) =>
  artwork?.kind === 'picture' ? artwork.alt : alt
export const valueOn = ({ data }: Pick<Frame, 'data'>, name: string) =>
  data?.find((one) => one.name === name)?.value ?? null
/** The values of a frame after a change to some of them. */
export function valuesAfter({ data = [] }: Pick<Frame, 'data'>, { steps }: typeof revalue.Type) {
  const next = new Map<string, string>(data.map(({ name, value }) => [name, value]))
  for (const { name, after } of steps)
    if (after === null) next.delete(name)
    else next.set(name, after)
  return [...next].map(([name, value]) => ({ name, value }))
}
