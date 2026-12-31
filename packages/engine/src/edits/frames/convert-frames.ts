import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { exactly } from '../../kernel/define/exactly.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { dateText } from '../../layout/mark.ts'
import { wrapped } from '../../layout/measure.ts'
import { type Board, type BoardReader, called, type Frame, type FrameId, frame } from '../../model/frame.ts'
import { holdsLanes, type Kanban, kanbanOf, laid, withFrames } from '../../model/kanban.ts'
import { asKind, contentName, converted, fillings, restyleParts } from '../../model/restyle.ts'
import { rework, reworking } from '../../model/rework.ts'
import type { Preset } from '../../model/shape.ts'
import { objectId } from '../../model/spatial-index.ts'
import { style as styles, written } from '../../model/style.ts'
import type { Theme } from '../../model/theme.ts'
import { frameChange } from '../undo/restore-frame.ts'

/** A frame with a content of its own, such as a table, shows that whatever its shape is. */
export const isConvertible = (item: Frame): boolean =>
  item.artwork === undefined && (item.card !== undefined || contentName(item) === undefined)

/** A card as a note, a shape or a text, with all that was written on it in the label. */
function withoutCard(whole: Frame, to: Preset, theme: Theme | undefined): Frame {
  const { card, runs: _runs, ...item } = whole
  const { description, status, person, due } = card ?? {}
  const label = [item.label, description, status, person, due && `Due ${dateText(due)}`]
      .filter((part) => part)
      .join('\n'),
    style = mustBe(styles, asKind(whole, to, theme))
  const lines = wrapped(label, item.width * 0.85, Infinity, style.size, style.bold).length
  return mustBe(frame, {
    ...item,
    label,
    height: Math.max(item.height, Math.ceil((lines * style.size * 1.25) / 0.85)),
    style,
  })
}

function withoutCards(state: BoardReader, items: readonly Frame[], to: Preset) {
  const next = new Map<FrameId, Frame>(
    items.map((item) => [
      item.id,
      item.card === undefined
        ? mustBe(frame, { ...item, style: asKind(item, to, state.theme) })
        : withoutCard(item, to, state.theme),
    ]),
  )
  const kanbans = new Map<FrameId | undefined, Kanban>()
  for (const { id } of items) {
    const kanban = kanbanOf(state, id)
    if (kanban !== undefined) kanbans.set((kanban.board ?? kanban.columns[0]?.frame)?.id, kanban)
  }
  const room = [...kanbans.values()].flatMap((kanban) => laid(withFrames(kanban, next))),
    seated = new Set(room.map(({ id }) => id)),
    all = [...room, ...[...next.values()].filter(({ id }) => !seated.has(id))]
  return reworking(state, all, kanbans.size === 0 ? undefined : [...next.keys()])
}

export const convertFrames = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'convertFrames',
  role: 'editor',
  says: 'Turn notes, shapes, plain texts, sections and cards into one another. They keep their text, size, lines and comments, and every part of their style that somebody has changed. What is written on a card goes into the label. For a note into a card use setCard',
  input: exactly({
    ids: Schema.Array(Schema.String).check(Schema.isMinLength(1), Schema.isMaxLength(1000)),
    to: written.preset,
  }),
  stored: Schema.Union([restyleParts, rework]),
  example: { ids: ['b_1', 'b_2'], to: 'note' },
  resolve: (state, { ids, to }) => {
    const items: Frame[] = []
    for (const key of ids) {
      const id = readAs(objectId, key),
        item = Result.isSuccess(id) ? state.frames.get(id.success) : undefined
      if (item === undefined) return refuse('deleted', `Choose an existing frame instead of ${key.slice(0, 80)}`)
      if (!isConvertible(item))
        return refuse(
          'invalid',
          `${called(item)} is a ${fillings(item)[0]}. Leave it out: only notes, shapes, texts, sections and cards can become one another`,
        )
      if (holdsLanes(state, item.id))
        return refuse('invalid', `${called(item)} holds swimlanes. Leave it out, or delete its lanes first`)
      items.push(item)
    }
    if (items.some((item) => item.card !== undefined)) return withoutCards(state, items, to)
    const frames = items.map((item) => {
      const look = converted(item, to, state.theme),
        after = Object.fromEntries(Object.entries(look).map(([name, value]) => [name, value ?? null]))
      const before = Object.fromEntries(
        Object.keys(after).map((name) => [name, item.style?.[name as keyof typeof item.style] ?? null]),
      )
      return { id: item.id, before, after }
    })
    return mustBe(restyleParts, { kind: 'restyle', frames })
  },
})
