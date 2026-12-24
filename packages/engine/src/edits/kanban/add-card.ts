import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { cardLayout, cardWidth } from '../../layout/card.ts'
import { card } from '../../model/card.ts'
import { type Board, type BoardReader, frame } from '../../model/frame.ts'
import { existing, freshId, kanbanOf, laid, withCard } from '../../model/kanban.ts'
import { ownId } from '../../model/own-id.ts'
import { rework, reworking } from '../../model/rework.ts'
import { tags as frameTags, mostTags } from '../../model/tag.ts'
import { usualLook } from '../../model/theme-look.ts'
import { tagsNamed } from '../../read/tags.ts'
import { frameChange } from '../undo/restore-frame.ts'

export const cardFields = {
  description: z.string().max(10_000),
  status: z.string().max(100),
  person: z.string().max(200),
  due: z.string().date(),
  tags: z.array(z.string().max(100)).max(mostTags).readonly(),
}
export const addCard = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'addCard',
  role: 'editor',
  says: 'Add a task card to a kanban column, by the ID of the column, or anywhere on the board with x and y',
  stored: rework,
  input: record({
    id: ownId,
    title: z.string().max(2000),
    column: z.string().optional().describe('The ID of a kanban column. It is also the status of the card'),
    before: z.string().nullable().optional().describe('The card in that column to put it above. Without it: last'),
    x: z.number().optional(),
    y: z.number().optional(),
    description: cardFields.description.optional(),
    status: cardFields.status.optional().describe('Only for a card outside a kanban'),
    person: cardFields.person.optional(),
    due: cardFields.due.optional(),
    tags: cardFields.tags.optional().describe('Names of tags. To choose their colours, use tagFrames'),
  }),
  example: { column: 'b_2', title: 'Write the release notes', person: 'Ana', due: '2026-07-03', tags: ['docs'] },
  resolve: (state, { id, title, column, before = null, x = 0, y = 0, ...given }, context) => {
    const { tags: names = [], ...rest } = given,
      about = card.safeParse(rest),
      tags = namedTags(state, names)
    if (isRefusal(tags)) return tags
    if (!about.success) return refuse('invalid', 'Leave out what is empty, and write the due date like 2026-07-03')
    const made = frame.safeParse({
      id: id ?? freshId(context.ids.next),
      parent: null,
      x,
      y,
      width: cardWidth,
      height: cardLayout({ label: title as never, width: cardWidth as never, card: about.data, tags }).height,
      label: title,
      clip: true,
      locked: false,
      card: about.data,
      ...(tags === undefined ? {} : { tags }),
      style: usualLook('taskCard', state.theme),
    })
    if (!made.success) return refuse('invalid', 'Supply finite board positions')
    if (state.frames.has(made.data.id)) return refuse('invalid', 'Use an ID that is not on the board yet')
    if (column === undefined) return reworking(state, [made.data])
    if (about.data.status !== undefined)
      return refuse('invalid', 'In a kanban the column is the status. Leave status out')
    const target = existing(state, column)
    if (isRefusal(target)) return target
    const kanban = target.kanban === 'column' ? kanbanOf(state, target.id) : undefined
    if (kanban === undefined) return refuse('invalid', 'Choose a column of a kanban')
    const next = existingCard(state, target.id, before)
    if (isRefusal(next)) return next
    return reworking(state, laid(withCard(kanban, made.data, { column: target.id, before: next })), [made.data.id])
  },
})

/** The tags of a card by their names, or nothing for none. */
export function namedTags(state: BoardReader, names: readonly string[]) {
  const written = names.filter((name) => name.trim() !== ''),
    tags = frameTags.optional().safeParse(
      written.length === 0
        ? undefined
        : tagsNamed(
            state,
            written.map((name) => ({ name })),
          ),
    )
  return tags.success ? tags.data : refuse('invalid', 'Give a tag a name on one line of at most 40 letters')
}

/** The card to put another one above, or null for the end of the column. */
export function existingCard(state: BoardReader, column: string, before: string | null) {
  if (before === null) return null
  const next = existing(state, before)
  if (isRefusal(next)) return next
  return next.parent === column ? next.id : refuse('invalid', 'Choose a card in the same column to put it above')
}
