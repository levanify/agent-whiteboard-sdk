import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { isRefusal, refuse } from '../../kernel/define/refusal.ts'
import { type CalendarInput, calendar, invalidCalendar, resizePlan } from '../../model/calendar.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceCalendar } from '../../model/frame-change.ts'
import { objectId } from '../../model/spatial-index.ts'
import { frameChange } from '../undo/restore-frame.ts'

const input: z.ZodType<{
  readonly id: string
  readonly calendar:
    | CalendarInput
    | { readonly kind: 'resize'; readonly id: string; readonly start: string; readonly end: string }
    | null
}> = record({
  id: z.string(),
  calendar: z
    .union([
      calendar,
      record({ kind: z.literal('resize'), id: z.string(), start: z.string().date(), end: z.string().date() }).refine(
        (r) => r.start <= r.end,
      ),
    ])
    .nullable(),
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
    const id = objectId.safeParse(input.id)
    if (!id.success) return refuse('invalid', 'Use a frame ID')
    const frame = state.frames.get(id.data)
    if (!frame) return refuse('deleted', 'Choose an existing frame')
    const next = input.calendar
    const after =
      next?.kind !== 'resize'
        ? next
        : frame.calendar
          ? resizePlan(frame.calendar, next.id, next.start, next.end)
          : invalidCalendar()
    if (after !== null && isRefusal(after)) return after
    return replaceCalendar.parse({ kind: 'calendar', id: frame.id, before: frame.calendar ?? null, after })
  },
})
