import { Schema } from 'effect'

const day = String.raw`(?:(?:\d\d[2468][048]|\d\d[13579][26]|\d\d0[48]|[02468][048]00|[13579][26]00)-02-29|\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\d|30)|(?:02)-(?:0[1-9]|1\d|2[0-8])))`
export const isCalendarDate = Schema.isPattern(new RegExp(`^${day}$`), { message: 'Invalid ISO date', format: 'date' })

export const isBase64 = Schema.makeFilter<string>(
  (text) => text.length % 4 === 0 && /^[0-9a-zA-Z+/]*={0,2}$/.test(text),
  {
    message: 'Invalid base64-encoded string',
    format: 'base64',
    contentEncoding: 'base64',
    pattern: '^$|^(?:[0-9a-zA-Z+/]{4})*(?:(?:[0-9a-zA-Z+/]{2}==)|(?:[0-9a-zA-Z+/]{3}=))?$',
  },
)

/** No more letters than this. It counts as Schema.isMaxCodePoints does, but only where a text could be too long. */
export function isUpTo(most: number, says?: Schema.Annotations.Filter) {
  const counting = Schema.isMaxCodePoints(most)
  return Schema.makeFilter<string>(
    (text) => text.length <= most || (text.length <= 2 * most && [...text].length <= most),
    { ...counting.annotations, ...says },
  )
}
