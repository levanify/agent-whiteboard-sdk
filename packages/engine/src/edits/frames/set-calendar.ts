import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { isCalendarDate } from '../../kernel/define/formats.ts'
import { record } from '../../kernel/define/ids.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { type CalendarInput, calendar, invalidCalendar, resizePlan } from '../../model/calendar.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceCalendar } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

const input: Schema.Codec<
  {
    readonly id: string
    readonly calendar:
      | CalendarInput
      | { readonly kind: 'resize'; readonly id: string; readonly start: string; readonly end: string }
      | null
  },
  unknown
> = record({
  id: Schema.String,
  calendar: Schema.NullOr(
    Schema.Union([
      calendar,
      record({
        kind: Schema.Literal('resize'),
        id: Schema.String,
        start: Schema.String.check(isCalendarDate),
        end: Schema.String.check(isCalendarDate),
      }).check(Schema.makeFilter((r) => r.start <= r.end)),
    ]),
  ),
})
export const setCalendar = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'setCalendar',
  role: 'editor',
  says: 'Show a schedule of whole days in a frame, replace it, or remove it with null',
  input,
  stored: replaceCalendar,
  example: {
    id: 'b_1',
    calendar: {
      kind: 'standalone',
      tasks: [{ id: 'r_1', label: 'Build', start: '2026-07-01', end: '2026-07-03', lane: 0 }],
      links: [],
    },
  },
  resolve: (state, input) => {
    const id = readAs(objectId, input.id)
    if (Result.isFailure(id)) return refuse('invalid', 'Use a frame ID')
    const frame = state.frames.get(id.success)
    if (!frame) return refuse('deleted', 'Choose an existing frame')
    const next = input.calendar
    const after =
      next?.kind !== 'resize'
        ? next
        : frame.calendar
          ? resizePlan(frame.calendar, next.id, next.start, next.end)
          : invalidCalendar()
    if (after !== null && isRefusal(after)) return after
    return mustBe(replaceCalendar, { kind: 'calendar', id: frame.id, before: frame.calendar ?? null, after })
  },
})
