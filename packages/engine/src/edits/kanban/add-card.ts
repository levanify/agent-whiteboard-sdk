import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { isCalendarDate, isUpTo } from '../../kernel/define/formats.ts'
import { record } from '../../kernel/define/ids.ts'
import { readAs } from '../../kernel/define/read-as.ts'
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
  description: Schema.String.check(isUpTo(10_000)),
  status: Schema.String.check(isUpTo(100)),
  person: Schema.String.check(isUpTo(200)),
  due: Schema.String.check(isCalendarDate),
  tags: Schema.Array(Schema.String.check(isUpTo(100)))
    .check(Schema.isMaxLength(mostTags))
    .annotate({ readOnly: true }),
}
export const addCard = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'addCard',
  role: 'editor',
  says: 'Add a task card to a kanban column, by the ID of the column, or anywhere on the board with x and y',
  stored: rework,
  input: record({
    id: ownId,
    title: Schema.String.check(isUpTo(2000)),
    column: Schema.optional(
      Schema.String.annotate({ description: 'The ID of a kanban column. It is also the status of the card' }),
    ),
    before: Schema.optional(
      Schema.NullOr(Schema.String).annotate({
        description: 'The card in that column to put it above. Without it: last',
      }),
    ),
    x: Schema.optional(Schema.Finite),
    y: Schema.optional(Schema.Finite),
    description: Schema.optional(cardFields.description),
    status: Schema.optional(cardFields.status.annotate({ description: 'Only for a card outside a kanban' })),
    person: Schema.optional(cardFields.person),
    due: Schema.optional(cardFields.due),
    tags: Schema.optional(
      cardFields.tags.annotate({ description: 'Names of tags. To choose their colours, use tagFrames' }),
    ),
  }),
  example: { column: 'b_2', title: 'Write the release notes', person: 'Ana', due: '2026-07-03', tags: ['docs'] },
  resolve: (state, { id, title, column, before = null, x = 0, y = 0, ...given }, context) => {
    const { tags: names = [], ...rest } = given,
      about = readAs(card, rest),
      tags = namedTags(state, names)
    if (isRefusal(tags)) return tags
    if (Result.isFailure(about))
      return refuse('invalid', 'Leave out what is empty, and write the due date like 2026-07-03')
    const made = readAs(frame, {
      id: id ?? freshId(context.ids.next),
      parent: null,
      x,
      y,
      width: cardWidth,
      height: cardLayout({ label: title as never, width: cardWidth as never, card: about.success, tags }).height,
      label: title,
      clip: true,
      locked: false,
      card: about.success,
      ...(tags === undefined ? {} : { tags }),
      style: usualLook('taskCard', state.theme),
    })
    if (Result.isFailure(made)) return refuse('invalid', 'Supply finite board positions')
    if (state.frames.has(made.success.id)) return refuse('invalid', 'Use an ID that is not on the board yet')
    if (column === undefined) return reworking(state, [made.success])
    if (about.success.status !== undefined)
      return refuse('invalid', 'In a kanban the column is the status. Leave status out')
    const target = existing(state, column)
    if (isRefusal(target)) return target
    const kanban = target.kanban === 'column' ? kanbanOf(state, target.id) : undefined
    if (kanban === undefined) return refuse('invalid', 'Choose a column of a kanban')
    const next = existingCard(state, target.id, before)
    if (isRefusal(next)) return next
    return reworking(state, laid(withCard(kanban, made.success, { column: target.id, before: next })), [
      made.success.id,
    ])
  },
})

/** The tags of a card by their names, or nothing for none. */
export function namedTags(state: BoardReader, names: readonly string[]) {
  const written = names.filter((name) => name.trim() !== ''),
    tags = readAs(
      Schema.optional(frameTags),
      written.length === 0
        ? undefined
        : tagsNamed(
            state,
            written.map((name) => ({ name })),
          ),
    )
  return Result.isSuccess(tags)
    ? tags.success
    : refuse('invalid', 'Give a tag a name on one line of at most 40 letters')
}

/** The card to put another one above, or null for the end of the column. */
export function existingCard(state: BoardReader, column: string, before: string | null) {
  if (before === null) return null
  const next = existing(state, before)
  if (isRefusal(next)) return next
  return next.parent === column ? next.id : refuse('invalid', 'Choose a card in the same column to put it above')
}
