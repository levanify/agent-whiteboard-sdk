import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceCalendar } from '../../model/frame-change.ts'
import { frameChange } from '../undo/restore-frame.ts'
import { noPlan, planChange } from './plan-change.ts'

export const deleteTask = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'deleteTask',
  role: 'editor',
  says: 'Delete one task of a schedule with its links',
  stored: replaceCalendar,
  input: record({ id: Schema.String, task: Schema.String }),
  example: { id: 'b_1', task: 'r_2' },
  resolve: (state, { id, task }) =>
    planChange(state, id, (plan) => {
      if (plan === undefined) return noPlan()
      const tasks = plan.tasks.filter((one) => one.id !== task)
      if (tasks.length === plan.tasks.length) return refuse('deleted', 'Choose a task in this schedule')
      if (tasks.length === 0) return refuse('invalid', 'A schedule keeps at least one task')
      return { ...plan, tasks, links: plan.links.filter((link) => link.from !== task && link.to !== task) }
    }),
})
