import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { cardHeight } from '../../layout/card.ts'
import { ancestry, type Board, type BoardReader, called, type Frame, frame } from '../../model/frame.ts'
import { columnOf, existing, inWorld, kanbanOf, laid, withCard, withStatus } from '../../model/kanban.ts'
import { rework, reworking } from '../../model/rework.ts'
import { frameChange } from '../undo/restore-frame.ts'
import { existingCard } from './add-card.ts'

export const moveCard = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'moveCard',
  role: 'editor',
  says: 'Move a card to a kanban column, or up and down in it, or out of the kanban to x and y. The others make room',
  stored: rework,
  input: record({
    id: Schema.String,
    column: Schema.NullOr(Schema.String).annotate({ description: 'null takes it out of the kanban' }),
    before: Schema.optional(
      Schema.NullOr(Schema.String).annotate({ description: 'The card to put it above. Without it: last' }),
    ),
    x: Schema.optional(Schema.Finite),
    y: Schema.optional(Schema.Finite),
  }),
  example: { id: 'b_5', column: 'b_3', before: null },
  resolve: (state, { id, column, before = null, x, y }) => {
    const item = existing(state, id)
    if (isRefusal(item)) return item
    if (item.kanban !== undefined) return refuse('invalid', 'Choose a card. moveKanbanColumn moves a column')
    const old = kanbanOf(state, item.id),
      place = { column, before, x, y }
    const moved = column === null ? outside(state, item, place) : into(state, item, column, before)
    if (isRefusal(moved)) return moved
    const isSame = moved.kanban !== undefined && moved.kanban.board?.id === old?.board?.id
    const left = old === undefined || isSame ? [] : laid(withCard(old, item))
    // A card carries what it became, so its old column must not put it back.
    return reworking(state, [...left, ...(moved.kanban === undefined ? [moved.item] : laid(moved.kanban))], [item.id])
  },
})

function into(state: BoardReader, item: Frame, column: string, before: string | null) {
  const target = existing(state, column)
  if (isRefusal(target)) return target
  const kanban = target.kanban === 'column' ? kanbanOf(state, target.id) : undefined
  if (kanban === undefined) return refuse('invalid', `${called(target)} is not a column of a kanban. Choose one`)
  const chain = ancestry(state, target.id, item.id)
  if (isRefusal(chain)) return chain
  const next = before === item.id ? null : existingCard(state, target.id, before)
  if (isRefusal(next)) return next
  const { status: _status, ...card } = item.card ?? {}
  const moving =
    item.card === undefined ? item : mustBe(frame, { ...item, card, height: cardHeight(item, { ...item, card }) })
  return { item: moving, kanban: withCard(kanban, moving, { column: target.id, before: next }) }
}
function outside(
  state: BoardReader,
  item: Frame,
  { x, y }: { readonly x?: number | undefined; readonly y?: number | undefined },
) {
  const at = inWorld(state, item)
  if (isRefusal(at)) return at
  const moving = readAs(frame, {
    ...withStatus(item, columnOf(state, item)),
    parent: null,
    x: x ?? at.x,
    y: y ?? at.y,
  })
  return Result.isSuccess(moving)
    ? { item: moving.success, kanban: undefined }
    : refuse('invalid', 'Supply finite board positions')
}
