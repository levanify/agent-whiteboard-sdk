import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { refuse } from '../../kernel/define/refusal.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceCalendar } from '../../model/frame-change.ts'
import { frameChange } from '../undo/restore-frame.ts'
import { noPlan, planChange } from './plan-change.ts'

export const unlinkTasks = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'unlinkTasks',
  role: 'editor',
  says: 'Take away the link between two tasks. Their dates stay',
  stored: replaceCalendar,
  input: record({ id: Schema.String, from: Schema.String, to: Schema.String }),
  example: { id: 'b_1', from: 'r_1', to: 'r_2' },
  resolve: (state, { id, from, to }) =>
    planChange(state, id, (plan) => {
      if (plan === undefined) return noPlan()
      const links = plan.links.filter((link) => link.from !== from || link.to !== to)
      return links.length === plan.links.length
        ? refuse('invalid', 'These two tasks are not linked')
        : { ...plan, links }
    }),
})
