import { Schema } from 'effect'
import { lastingText, record } from '../kernel/define/ids.ts'
import { rewritten } from '../kernel/define/rewriting.ts'
import { colour } from './style.ts'

export const mostTags = 20
export const tagName = lastingText('TagName', 40, /^\S(?:[^\r\n]*\S)?$/).check(
  Schema.makeFilter((name) => name.isWellFormed()),
)
const tag = record({ name: tagName, colour })
export type Tag = typeof tag.Type
const inOrder = (a: Tag, b: Tag): number => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
/** Always in the order of their names, so that two people can add some at the same time and see the same. */
export const tags = rewritten(Schema.Array(tag).check(Schema.isMinLength(1), Schema.isMaxLength(mostTags)), (list) =>
  list.toSorted(inOrder),
)
  .check(
    Schema.makeFilter((list) => new Set(list.map(({ name }) => name)).size === list.length, {
      message: 'Name each tag once',
    }),
  )
  .annotate({ readOnly: true })
