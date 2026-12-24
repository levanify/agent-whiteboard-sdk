import { z } from 'zod'
import { lastingId, lastingNumber, lastingText, record } from '../kernel/define/ids.ts'
import { refuse } from '../kernel/define/refusal.ts'

const row = lastingId('Record', 'r_')
const title = lastingText('TaskLabel', 512, /\S/).refine((s) => s.isWellFormed())
const index = lastingNumber('TaskCount').refine((n) => Number.isSafeInteger(n) && n >= 0)
const iso = z.string().date()
const date = lastingText('TaskDate', 10).refine((value) => iso.safeParse(value).success)
const task = record({ id: row, start: date, end: date, label: title, lane: index }).refine(
  (item) => item.end >= item.start,
)
const link = record({ from: row, to: row, lag: index })
const local = record({
  kind: z.literal('standalone'),
  tasks: z.array(task).min(1).max(500).readonly(),
  links: z.array(link).max(1000).readonly(),
})
export type Local = z.output<typeof local>
type Task = z.output<typeof task>
const milliseconds = 86_400_000
export const invalidCalendar = () =>
  refuse('invalid', 'Use ISO task dates, valid lanes and acyclic finish-to-start dependencies')
export function ordinal(day: string) {
  return (
    new Date(0).setUTCFullYear(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) /
    milliseconds
  )
}
export function validRange(start: string, end: string) {
  return iso.safeParse(start).success && iso.safeParse(end).success && start <= end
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
export const calendar = local.refine(validPlan)
export type CalendarInput = z.input<typeof calendar>

const dayText = (at: number): string => new Date(at * milliseconds).toISOString().slice(0, 10)
/** Moves each task that starts too early to the first day after the tasks it waits for. The held one has to stay. */
function settled(plan: Local, held?: string) {
  const tasks = new Map(plan.tasks.map((task) => [task.id, task])),
    outgoing = new Map<Task['id'], z.output<typeof link>[]>(),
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
    if (start !== first) tasks.set(item.id, task.parse({ ...item, start: dayText(start), end: dayText(finish) }))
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
export function badTask({ issues: [issue] }: z.ZodError) {
  const part = issue?.path.at(-1)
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
  const next = task.safeParse({
    ...now,
    label: given.label ?? now.label,
    start: given.start ?? now.start,
    end: given.end ?? now.end,
    lane: given.lane ?? now.lane,
  })
  if (!next.success) return badTask(next.error)
  return settled({ ...plan, tasks: plan.tasks.map((item) => (item === now ? next.data : item)) }, id)
}
export function linkTasks(plan: Local, from: string, to: string, lag: number) {
  const next = link.safeParse({ from, to, lag }),
    known = [from, to].every((id) => plan.tasks.some((item) => item.id === id))
  if (!next.success || !known) return refuse('deleted', 'This schedule has no such task. Read it again for the IDs')
  if (from === to) return refuse('invalid', 'A task cannot wait for itself')
  const others = plan.links.filter((item) => item.from !== from || item.to !== to)
  return settled({ ...plan, links: [...others, next.data] })
}
