import { Result } from 'effect'
import { readAs } from '../../kernel/define/read-as.ts'
import { isRefusal, type Refusal, refuse } from '../../kernel/define/refusal.ts'
import { scheduleHeight } from '../../layout/schedule.ts'
import type { Local } from '../../model/calendar.ts'
import type { BoardReader } from '../../model/frame.ts'
import { replaceCalendar, resizedWith } from '../../model/frame-change.ts'
import { existing } from '../../model/kanban.ts'

/** Changes the schedule of a frame, which gets higher or lower with the number of lanes. */
export function planChange(
  state: BoardReader,
  id: string,
  change: (plan: Local | undefined) => Local | Refusal<'invalid' | 'deleted'>,
) {
  const item = existing(state, id)
  if (isRefusal(item)) return item
  const { calendar: before, width } = item,
    after = change(before)
  if (isRefusal(after)) return after
  const next = readAs(replaceCalendar, {
    kind: 'calendar',
    id: item.id,
    before: before ?? null,
    after,
    size:
      before && resizedWith(item, { width, height: scheduleHeight(before) }, { width, height: scheduleHeight(after) }),
  })
  return Result.isSuccess(next) ? next.success : refuse('invalid', 'A schedule holds up to 500 tasks and 1,000 links')
}
export const noPlan = () =>
  refuse('invalid', 'This frame has no schedule. Choose one that has, or start one with addTask')
