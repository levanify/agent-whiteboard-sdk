import { Result, Schema, Struct } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { exactly } from '../../kernel/define/exactly.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import { type Board, type BoardReader, called } from '../../model/frame.ts'
import { holdsLanes } from '../../model/kanban.ts'
import { partNames, restyleParts } from '../../model/restyle.ts'
import { objectId } from '../../model/spatial-index.ts'
import { firstStyle, styleParts, styleProblem, written, writtenExtras } from '../../model/style.ts'
import { frameChange } from '../undo/restore-frame.ts'

const set = exactly({
  ...Schema.Struct(Struct.map(Schema.Struct(written).fields, Schema.optional)).fields,
  degrees: Schema.optional(Schema.NullOr(writtenExtras.degrees)),
  flipX: Schema.optional(Schema.NullOr(writtenExtras.flipX)),
  flipY: Schema.optional(Schema.NullOr(writtenExtras.flipY)),
  underline: Schema.optional(Schema.NullOr(writtenExtras.underline)),
  strike: Schema.optional(Schema.NullOr(writtenExtras.strike)),
  font: Schema.optional(Schema.NullOr(writtenExtras.font)),
  align: Schema.optional(Schema.NullOr(writtenExtras.align)),
  verticalAlign: Schema.optional(Schema.NullOr(writtenExtras.verticalAlign)),
  list: Schema.optional(Schema.NullOr(writtenExtras.list)),
  borderColour: Schema.optional(Schema.NullOr(writtenExtras.borderColour)),
  accent: Schema.optional(Schema.NullOr(writtenExtras.accent)),
  borderWidth: Schema.optional(Schema.NullOr(writtenExtras.borderWidth)),
  dash: Schema.optional(Schema.NullOr(writtenExtras.dash)),
  opacity: Schema.optional(Schema.NullOr(writtenExtras.opacity)),
  language: Schema.optional(Schema.NullOr(writtenExtras.language)),
  outline: Schema.optional(Schema.NullOr(writtenExtras.outline)),
}).annotate({ description: 'Only the properties to change. Null puts one back to how it looks when nobody set it' })
export type StyleSet = typeof set.Type

export const restyleFrames = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'restyleFrames',
  role: 'editor',
  says: 'Change some style properties of one or many frames, and leave the rest of their style as it is. Tables, charts, schedules, cards and kanbans keep the size and place of their own text, and can only have the shapes rect and rounded',
  stored: restyleParts,
  input: exactly({ ids: Schema.Array(Schema.String).check(Schema.isMinLength(1), Schema.isMaxLength(1000)), set }),
  example: { ids: ['b_1'], set: { fill: '#ffdd66', dash: 'dashed', align: 'left' } },
  resolve: (state, { ids, set }) => {
    const given = readAs(styleParts, set)
    if (Result.isFailure(given)) return styleProblem(given.failure)
    if (partNames(given.success).length === 0) return refuse('invalid', 'Name a style property to change')
    const frames = []
    for (const key of ids) {
      const id = readAs(objectId, key),
        item = Result.isSuccess(id) ? state.frames.get(id.success) : undefined
      if (item === undefined) return refuse('deleted', `Choose an existing frame instead of ${key.slice(0, 80)}`)
      if (given.success.degrees && (item.lane !== undefined || holdsLanes(state, item.id)))
        return refuse('invalid', `${called(item)} is part of swimlanes, which stand straight. Leave out degrees`)
      const { style } = item,
        after =
          style === undefined
            ? { ...firstStyle(set.preset ?? 'rect', state.theme), ...set }
            : style.outline !== undefined && set.preset !== undefined
              ? { outline: null, ...set }
              : set
      const before = Object.fromEntries(
        partNames(mustBe(styleParts, after)).map((name) => [name, style?.[name] ?? null] as const),
      )
      frames.push({ id: item.id, before, after })
    }
    return mustBe(restyleParts, { kind: 'restyle', frames })
  },
})
