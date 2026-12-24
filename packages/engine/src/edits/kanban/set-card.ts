import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { cardHeight } from '../../layout/card.ts'
import { card } from '../../model/card.ts'
import { type Board, type BoardReader, frame } from '../../model/frame.ts'
import { existing, type Kanban, kanbanOf, laid, withCard, withFrames } from '../../model/kanban.ts'
import { asKind, misfit } from '../../model/restyle.ts'
import { rework, reworking } from '../../model/rework.ts'
import { frameChange } from '../undo/restore-frame.ts'
import { cardFields, namedTags } from './add-card.ts'

export const setCard = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'setCard',
  role: 'editor',
  says: 'Change parts of a card and leave the rest as it is. null empties a part. In a kanban, a new status moves the card to the column of that name. It also turns a note or box into a card',
  stored: rework,
  input: record({
    id: z.string(),
    title: z.string().max(2000).optional(),
    description: cardFields.description.nullable().optional(),
    status: cardFields.status.nullable().optional(),
    person: cardFields.person.nullable().optional(),
    due: cardFields.due.nullable().optional(),
    tags: cardFields.tags.nullable().optional(),
  }),
  example: { id: 'b_5', person: 'Ana', due: null },
  resolve: (state, { id, title, status, tags: names, ...given }) => {
    const item = existing(state, id)
    if (isRefusal(item)) return item
    const problem = misfit(item, { ...item, style: undefined, card: card.parse({}) })
    if (problem !== undefined) return problem
    if (item.card === undefined && state.children.has(item.id))
      return refuse('invalid', 'Take out what is in this frame first. It would lie on the words of the card')
    const kanban = kanbanOf(state, item.id)
    const column = status == null || kanban === undefined ? undefined : columnNamed(kanban, status)
    if (isRefusal(column)) return column
    const parts = { ...item.card, ...given, ...(kanban === undefined && status !== undefined ? { status } : {}) }
    const isEmpty = (part: unknown) => part == null || (typeof part === 'string' && part.trim() === '')
    const about = Object.fromEntries(Object.entries(parts).filter(([, part]) => !isEmpty(part)))
    // The title of a card has one look for all of it.
    const { tags: before, runs: _runs, ...rest } = item,
      tags = names === undefined ? before : namedTags(state, names ?? [])
    if (isRefusal(tags)) return tags
    const style = item.card === undefined ? asKind(item, 'taskCard', state.theme) : item.style
    const next = frame.safeParse({
      ...{ ...rest, label: title ?? item.label, card: about, style },
      ...(tags === undefined ? {} : { tags }),
    })
    if (!next.success || next.data.card === undefined)
      return refuse('invalid', 'Use shorter text, and write the due date like 2026-07-03')
    const changed = frame.parse({ ...next.data, height: cardHeight(item, { ...next.data, card: next.data.card }) })
    if (kanban === undefined) return reworking(state, [changed])
    return reworking(
      state,
      laid(
        column === undefined || column === item.parent
          ? withFrames(kanban, new Map([[item.id, changed]]))
          : withCard(kanban, changed, { column, before: null }),
      ),
      [item.id],
    )
  },
})

function columnNamed({ columns }: Kanban, status: string) {
  const named = columns.find(({ frame }) => frame.label.trim().toLowerCase() === status.trim().toLowerCase())
  if (named !== undefined) return named.frame.id
  return refuse('invalid', `This kanban has the columns ${columns.map(({ frame }) => frame.label).join(', ')}`)
}
