import { Result, Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { isCalendarDate } from '../../kernel/define/formats.ts'
import { record } from '../../kernel/define/ids.ts'
import { readAs } from '../../kernel/define/read-as.ts'
import { isRefusal, type Refusal, refuse } from '../../kernel/define/refusal.ts'
import { badTask, calendar, type Local, linkTasks } from '../../model/calendar.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceCalendar } from '../../model/frame-change.ts'
import { frameChange } from '../undo/restore-frame.ts'
import { planChange } from './plan-change.ts'

export const addTask = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'addTask',
  role: 'editor',
  says: 'Add a task to the schedule on a frame, or start one there',
  stored: replaceCalendar,
  input: record({
    id: Schema.String,
    task: Schema.optional(Schema.String.annotate({ description: 'Your own ID for it, r_...' })),
    label: Schema.String,
    start: Schema.String.check(isCalendarDate),
    end: Schema.String.check(isCalendarDate),
    lane: Schema.optional(Schema.Natural.annotate({ description: 'Its row, from 0. Without it: a new row' })),
    after: Schema.optional(
      Schema.Array(Schema.String)
        .check(Schema.isMaxLength(100))
        .annotate({ readOnly: true })
        .annotate({ description: 'The tasks it waits for' }),
    ),
  }),
  example: { id: 'b_1', label: 'Test', start: '2026-07-06', end: '2026-07-08', after: ['r_1'] },
  resolve: (state, { id, task, label, start, end, lane, after = [] }, context) =>
    planChange(state, id, (plan) => {
      const tasks = plan?.tasks ?? [],
        key = task ?? `r_${context.ids.next().replace(/[^a-zA-Z0-9]/g, '')}`,
        row = lane ?? Math.max(-1, ...tasks.map((one) => one.lane)) + 1
      if (tasks.some((one) => one.id === key)) return refuse('invalid', 'Use an ID that is not in the schedule yet')
      const made = readAs(calendar, {
        kind: 'standalone',
        tasks: [...tasks, { id: key, label, start, end, lane: row }],
        links: plan?.links ?? [],
      })
      if (Result.isFailure(made)) return badTask(made.failure)
      let next: Local | Refusal<'invalid' | 'deleted'> = made.success
      for (const from of after) if (!isRefusal(next)) next = linkTasks(next, from, key, 0)
      return next
    }),
})
