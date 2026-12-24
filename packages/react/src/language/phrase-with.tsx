import { Fragment, type ReactNode } from 'react'
import { type Fill, formOf } from './phrase.ts'
import { locale, wordFor } from './speaking.ts'

/** Like `phrase`, for a sentence with a link, a button or a field in it. */
export const phraseWith = ((english: string, values: Readonly<Record<string, ReactNode>> = {}): ReactNode =>
  formOf(wordFor(english) ?? english, values, locale())
    .split(/\{(\w+)\}/)
    .map((part, at) => <Fragment key={at}>{at % 2 === 0 ? part : values[part]}</Fragment>)) as (
  ...given: Parameters<Fill<ReactNode>>
) => ReactNode
