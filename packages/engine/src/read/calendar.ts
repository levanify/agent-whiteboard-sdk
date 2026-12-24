import { z } from 'zod'
import type { SessionEvent } from '../kernel/changes/local-session.ts'
import { isRefusal, type Refusal, refuse } from '../kernel/define/refusal.ts'
import { atLeast, type Role, roles } from '../kernel/define/role.ts'
import { type CalendarInput, invalidCalendar, ordinal, resizePlan, validRange } from '../model/calendar.ts'
import { ancestry, type BoardReader } from '../model/frame.ts'
import { objectId } from '../model/spatial-index.ts'

interface Session {
  readonly revision: number
  readonly reader: BoardReader | undefined
  readonly editAt: (
    revision: number,
    edits: readonly { readonly edit: 'setCalendar'; readonly id: string; readonly calendar: CalendarInput }[],
  ) => SessionEvent | Refusal
}
const key = z.string().regex(/^r_[0-9A-Za-z]+$/)
const denied = () => refuse('not_allowed', 'Choose an accessible schedule on a visible frame')

export function schedule(session: Session, id: string, role: () => Role | undefined) {
  function resolve(edit: boolean) {
    const current = role()
    const frame = objectId.safeParse(id)
    if (
      !frame.success ||
      session.reader === undefined ||
      current === undefined ||
      !roles.includes(current) ||
      (edit && !atLeast(current, 'editor'))
    )
      return denied()
    const chain = ancestry(session.reader, frame.data)
    if (isRefusal(chain) || chain.some((item) => item.hidden)) return denied()
    if (edit && chain.some((item) => item.locked))
      return refuse('locked', 'Unlock the calendar frame and its ancestors')
    return chain.at(-1)?.calendar ?? denied()
  }
  function visible(first: string, last: string) {
    const plan = resolve(false)
    if (isRefusal(plan)) return plan
    if (!validRange(first, last)) return invalidCalendar()
    const start = ordinal(first),
      end = ordinal(last)
    const tasks = plan.tasks.filter((item) => item.end >= first && item.start <= last)
    tasks.sort((a, b) => (a.start === b.start ? a.lane - b.lane : ordinal(a.start) - ordinal(b.start)))
    return tasks.map((item) => {
      const visible = Math.max(start, ordinal(item.start))
      return {
        id: item.id,
        label: item.label,
        lane: item.lane,
        offset: visible - start,
        days: Math.min(end, ordinal(item.end)) - visible + 1,
      }
    })
  }
  function resize(revision: number, task: string, first: string, last: string) {
    const plan = resolve(true)
    if (isRefusal(plan)) return plan
    if (session.revision !== revision) return refuse('changed_since', 'Refresh the board schedule')
    if (!validRange(first, last) || !key.safeParse(task).success) return invalidCalendar()
    const calendar = resizePlan(plan, task, first, last)
    return isRefusal(calendar) ? calendar : session.editAt(revision, [{ edit: 'setCalendar', id, calendar }])
  }
  return Object.freeze({ window: visible, resize })
}
