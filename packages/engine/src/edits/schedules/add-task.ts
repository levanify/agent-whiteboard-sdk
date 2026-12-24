import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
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
    id: z.string(),
    task: z.string().optional().describe('Your own ID for it, r_...'),
    label: z.string(),
    start: z.string().date(),
    end: z.string().date(),
    lane: z.int().nonnegative().optional().describe('Its row, from 0. Without it: a new row'),
    after: z.array(z.string()).max(100).readonly().optional().describe('The tasks it waits for'),
  }),
  example: { id: 'b_1', label: 'Test', start: '2026-07-06', end: '2026-07-08', after: ['r_1'] },
  resolve: (state, { id, task, label, start, end, lane, after = [] }, context) =>
    planChange(state, id, (plan) => {
      const tasks = plan?.tasks ?? [],
        key = task ?? `r_${context.ids.next().replace(/[^a-zA-Z0-9]/g, '')}`,
        row = lane ?? Math.max(-1, ...tasks.map((one) => one.lane)) + 1
      if (tasks.some((one) => one.id === key)) return refuse('invalid', 'Use an ID that is not in the schedule yet')
      const made = calendar.safeParse({
        kind: 'standalone',
        tasks: [...tasks, { id: key, label, start, end, lane: row }],
        links: plan?.links ?? [],
      })
      if (!made.success) return badTask(made.error)
      let next: Local | Refusal<'invalid' | 'deleted'> = made.data
      for (const from of after) if (!isRefusal(next)) next = linkTasks(next, from, key, 0)
      return next
    }),
})
