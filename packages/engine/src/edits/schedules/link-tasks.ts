import { Schema } from 'effect'
import { defineEdit } from '../../kernel/define/edit.ts'
import { record } from '../../kernel/define/ids.ts'
import { linkTasks as link } from '../../model/calendar.ts'
import type { Board, BoardReader } from '../../model/frame.ts'
import { replaceCalendar } from '../../model/frame-change.ts'
import { frameChange } from '../undo/restore-frame.ts'
import { noPlan, planChange } from './plan-change.ts'

export const linkTasks = defineEdit<BoardReader, Board>()({
  ...frameChange,
  name: 'linkTasks',
  role: 'editor',
  says: 'Let one task wait for another. It moves to a later day if it starts too early',
  stored: replaceCalendar,
  input: record({
    id: Schema.String,
    from: Schema.String.annotate({ description: 'The task that has to end first' }),
    to: Schema.String.annotate({ description: 'The task that waits' }),
    lag: Schema.optional(Schema.Natural.annotate({ description: 'Free days between them' })),
  }),
  example: { id: 'b_1', from: 'r_1', to: 'r_2' },
  resolve: (state, { id, from, to, lag = 0 }) =>
    planChange(state, id, (plan) => (plan === undefined ? noPlan() : link(plan, from, to, lag))),
})
