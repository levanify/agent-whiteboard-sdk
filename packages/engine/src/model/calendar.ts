import { Result, Schema } from 'effect'
import { isCalendarDate } from '../kernel/define/formats.ts'
import { lastingId, lastingNumber, lastingText, record } from '../kernel/define/ids.ts'
import { problemsOf } from '../kernel/define/input-problem.ts'
import { mustBe } from '../kernel/define/must-be.ts'
import type { Unread } from '../kernel/define/read-as.ts'
import { readAs } from '../kernel/define/read-as.ts'
import { refuse } from '../kernel/define/refusal.ts'

const row = lastingId('Record', 'r_')
const title = lastingText('TaskLabel', 512, /\S/).check(Schema.makeFilter((s) => s.isWellFormed()))
const index = lastingNumber('TaskCount').check(Schema.makeFilter((n) => Number.isSafeInteger(n) && n >= 0))
const iso = Schema.String.check(isCalendarDate)
const date = lastingText('TaskDate', 10).check(Schema.makeFilter((value) => Result.isSuccess(readAs(iso, value))))
const task = record({ id: row, start: date, end: date, label: title, lane: index }).check(
  Schema.makeFilter((item) => item.end >= item.start),
)
const link = record({ from: row, to: row, lag: index })
const local = record({
  kind: Schema.Literal('standalone'),
  tasks: Schema.Array(task).check(Schema.isMinLength(1), Schema.isMaxLength(500)).annotate({ readOnly: true }),
  links: Schema.Array(link).check(Schema.isMaxLength(1000)).annotate({ readOnly: true }),
})
export type Local = typeof local.Type
type Task = typeof task.Type
const milliseconds = 86_400_000
export const invalidCalendar = () =>
  refuse('invalid', 'Use ISO task dates, valid lanes and acyclic finish-to-start dependencies')
/** The day it is at a time, in the time zone of this computer. */
export function dayAt(time: number): string {
  const at = new Date(time)
  return [at.getFullYear(), at.getMonth() + 1, at.getDate()].map((part) => String(part).padStart(2, '0')).join('-')
}
export function ordinal(day: string) {
  return (
    new Date(0).setUTCFullYear(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) /
    milliseconds
  )
}
export function validRange(start: string, end: string) {
  return Result.isSuccess(readAs(iso, start)) && Result.isSuccess(readAs(iso, end)) && start <= end
}

function validPlan(plan: Local) {
  const tasks = new Map(plan.tasks.map((item) => [item.id, item]))
  if (tasks.size !== plan.tasks.length) return false
  const seen = new Set<string>()
  for (const { from, to, lag } of plan.links) {
    const before = tasks.get(from),
      after = tasks.get(to),
      key = from + '/' + to
    if (
      before === undefined ||
      after === undefined ||
      seen.has(key) ||
      ordinal(before.end) + lag >= ordinal(after.start)
    )
      return false
    seen.add(key)
  }
  return true
}
export const calendar = local.check(Schema.makeFilter(validPlan))
export type CalendarInput = typeof calendar.Encoded

const dayText = (at: number): string => new Date(at * milliseconds).toISOString().slice(0, 10)
/** Moves each task that starts too early to the first day after the tasks it waits for. The held one has to stay. */
function settled(plan: Local, held?: string) {
  const tasks = new Map(plan.tasks.map((task) => [task.id, task])),
    outgoing = new Map<Task['id'], (typeof link.Type)[]>(),
    incoming = new Map<Task['id'], number>()
  for (const edge of plan.links) {
    outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge])
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1)
  }
  const queue = plan.tasks.filter((item) => !incoming.has(item.id)),
    earliest = new Map<Task['id'], { readonly day: number; readonly after: string }>()
  for (const item of queue) {
    const first = ordinal(item.start),
      least = earliest.get(item.id)
    if (item.id === held && least !== undefined && least.day > first)
      return refuse(
        'invalid',
        `“${item.label}” waits for “${least.after}”, so it can start on ${dayText(least.day)} at the earliest`,
      )
    const start = Math.max(first, least?.day ?? first),
      finish = start + ordinal(item.end) - first
    if (finish > ordinal('9999-12-31')) return invalidCalendar()
    if (start !== first) tasks.set(item.id, mustBe(task, { ...item, start: dayText(start), end: dayText(finish) }))
    for (const edge of outgoing.get(item.id) ?? []) {
      const successor = tasks.get(edge.to)
      if (successor === undefined) return invalidCalendar()
      const remaining = (incoming.get(edge.to) ?? 0) - 1,
        day = finish + edge.lag + 1
      incoming.set(edge.to, remaining)
      if (remaining === 0) queue.push(successor)
      if (day > (earliest.get(edge.to)?.day ?? Number.NEGATIVE_INFINITY))
        earliest.set(edge.to, { day, after: item.label })
    }
  }
  if (queue.length < plan.tasks.length)
    return refuse('invalid', 'These tasks would wait for each other in a circle. Remove one of the links first')
  return { ...plan, tasks: Array.from(tasks.values()) }
}

export function resizePlan(plan: Local, id: string, start: string, end: string) {
  return changeTask(plan, id, { start, end })
}
/** What to put right in a task that cannot be. */
export function badTask(unread: Unread) {
  const [problem] = problemsOf(unread),
    part = problem?.path.at(-1)
  if (part === 'id') return refuse('invalid', 'Write the ID of a task as r_ and then letters or digits')
  if (part === 'lane') return refuse('invalid', 'Count the rows of a schedule in whole numbers from 0')
  if (part === 'label') return refuse('invalid', 'Give the task a name of at most 512 letters')
  if (part === 'tasks') return refuse('invalid', 'A schedule holds up to 500 tasks')
  return refuse('invalid', 'A task cannot end before it starts')
}
export function changeTask(
  plan: Local,
  id: string,
  given: { readonly [Key in 'label' | 'start' | 'end']?: string | undefined } & { readonly lane?: number | undefined },
) {
  const now = plan.tasks.find((item) => item.id === id)
  if (now === undefined) return refuse('deleted', 'This schedule has no such task. Read it again for the IDs')
  const next = readAs(task, {
    ...now,
    label: given.label ?? now.label,
    start: given.start ?? now.start,
    end: given.end ?? now.end,
    lane: given.lane ?? now.lane,
  })
  if (Result.isFailure(next)) return badTask(next.failure)
  return settled({ ...plan, tasks: plan.tasks.map((item) => (item === now ? next.success : item)) }, id)
}
export function linkTasks(plan: Local, from: string, to: string, lag: number) {
  const next = readAs(link, { from, to, lag }),
    known = [from, to].every((id) => plan.tasks.some((item) => item.id === id))
  if (Result.isFailure(next) || !known)
    return refuse('deleted', 'This schedule has no such task. Read it again for the IDs')
  if (from === to) return refuse('invalid', 'A task cannot wait for itself')
  const others = plan.links.filter((item) => item.from !== from || item.to !== to)
  return settled({ ...plan, links: [...others, next.success] })
}
