import { phrase } from '@agent-whiteboard/react'
import type { Choice, Wish } from './import-work.ts'
import { pageNumbers } from './page-numbers.ts'

/** What somebody filled in about a file with several pages, slides or sheets, or what is wrong with that. */
export function wishFrom(choice: Choice, fields: FormData): Wish | string {
  if (choice.kind === 'xlsx') return { sheet: String(fields.get('sheet')), range: String(fields.get('range')) }
  if (choice.kind === 'pptx') {
    const slides = fields.getAll('slide').map(Number)
    return slides.length === 0 ? phrase('Choose at least one slide') : { slides }
  }
  const pages = pageNumbers(String(fields.get('pages')), choice.count)
  return pages === undefined
    ? phrase('Write pages from 1 to {count}, such as 1-3, 5', { count: choice.count })
    : { pages }
}
