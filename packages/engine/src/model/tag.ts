import { z } from 'zod'
import { lastingText, record } from '../kernel/define/ids.ts'
import { colour } from './style.ts'

export const mostTags = 20
export const tagName = lastingText('TagName', 40, /^\S(?:[^\r\n]*\S)?$/).refine((name) => name.isWellFormed())
const tag = record({ name: tagName, colour })
export type Tag = z.output<typeof tag>
const inOrder = (a: Tag, b: Tag): number => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
/** Always in the order of their names, so that two people can add some at the same time and see the same. */
export const tags = z
  .array(tag)
  .min(1)
  .max(mostTags)
  .overwrite((list) => list.toSorted(inOrder))
  .refine((list) => new Set(list.map(({ name }) => name)).size === list.length, 'Name each tag once')
  .readonly()
