import { Schema } from 'effect'
import { type Permanent, Place, record } from './ids.ts'
import { mustBe } from './read-as.ts'

export type { Place }
export const placeOf = (...ids: readonly [string & Permanent, ...(string & Permanent)[]]): Place =>
  mustBe(Place, ids.join('/'))
export const placeFrom = (text: string): Place => mustBe(Place, text)
export const placesIn = (place: Place): readonly string[] => place.split('/')

export type Gap = readonly [Place | 'start', Place | 'end']
export const what = ['content', 'format', 'existence', 'meaning'] as const
export type What = (typeof what)[number]

export const Touch = Schema.Union([
  record({ writes: Place, what: Schema.Literals(what) }),
  record({ uses: Place, what: Schema.Literals(what) }),
  record({
    opens: Schema.Tuple([
      Schema.Union([Schema.Literal('start'), Place]),
      Schema.Union([Schema.Literal('end'), Place]),
    ]).annotate({ readOnly: true }),
  }),
  record({ joins: Place }),
])
export type Touch = typeof Touch.Type
export type Overlap = (a: Place | Gap, b: Place) => boolean

export function clash(a: Touch, b: Touch, overlap: Overlap): boolean {
  if ('joins' in a)
    return 'joins' in b
      ? a.joins === b.joins
      : 'writes' in b && (b.what === 'content' || b.what === 'existence') && overlap(b.writes, a.joins)
  if ('joins' in b) return clash(b, a, overlap)
  if ('opens' in a) return 'uses' in b && b.what === 'existence' && overlap(a.opens, b.uses)
  if ('opens' in b) return clash(b, a, overlap)
  if ('uses' in a) return 'writes' in b && clash(b, a, overlap)
  const other = 'uses' in b ? b.uses : b.writes
  return (
    (a.what === b.what || a.what === 'existence' || ('writes' in b && b.what === 'existence')) &&
    overlap(a.writes, other)
  )
}
