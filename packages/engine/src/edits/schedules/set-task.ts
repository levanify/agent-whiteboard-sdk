import { z } from 'zod'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { changeTask } from '../../model/calendar.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceCalendar } from '../../model/frame-change.ts'
import { frameChange } from '../undo/restore-frame.ts'
import { noPlan, planChange } from './plan-change.ts'

export const setTask = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'setTask',
  role: 'editor',
  says: 'Change the name, dates or row of one task. The tasks that wait for it move along',
  stored: replaceCalendar,
  input: record({
    id: z.string(),
    task: z.string(),
    label: z.string().optional(),
    start: z.string().date().optional(),
    end: z.string().date().optional(),
    lane: z.int().nonnegative().optional(),
  }),
  example: { id: 'b_1', task: 'r_1', end: '2026-07-04' },
  resolve: (state, { id, task, ...given }) =>
    planChange(state, id, (plan) => (plan === undefined ? noPlan() : changeTask(plan, task, given))),
})
