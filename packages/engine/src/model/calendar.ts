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
type Local = z.output<typeof local>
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

export function resizePlan(plan: Local, id: string, start: string, end: string) {
  const key = row.safeParse(id)
  const tasks = new Map(plan.tasks.map((task) => [task.id, task]))
  if (!key.success || !tasks.has(key.data)) return refuse('deleted', 'Choose a task in this calendar')
  const outgoing = new Map<Task['id'], z.output<typeof link>[]>(),
    incoming = new Map<Task['id'], number>()
  for (const edge of plan.links) {
    const links = outgoing.get(edge.from) ?? []
    links.push(edge)
    outgoing.set(edge.from, links)
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1)
  }
  const queue = plan.tasks.filter((item) => !incoming.has(item.id))
  const earliest = new Map<Task['id'], number>()
  for (const item of queue) {
    const first = ordinal(item.id === id ? start : item.start),
      last = ordinal(item.id === id ? end : item.end)
    const next = Math.max(first, earliest.get(item.id) ?? first)
    if (item.id === id && next > first) return invalidCalendar()
    const finish = next + (last - first)
    if (finish > ordinal('9999-12-31')) return invalidCalendar()
    if (item.id === id || next !== first) {
      tasks.set(
        item.id,
        task.parse({
          ...item,
          start: new Date(next * milliseconds).toISOString().slice(0, 10),
          end: new Date(finish * milliseconds).toISOString().slice(0, 10),
        }),
      )
    }
    for (const edge of outgoing.get(item.id) ?? []) {
      const successor = tasks.get(edge.to)
      if (successor === undefined) return invalidCalendar()
      const remaining = (incoming.get(edge.to) ?? 0) - 1
      incoming.set(edge.to, remaining)
      if (remaining === 0) queue.push(successor)
      const minimum = finish + edge.lag + 1
      earliest.set(edge.to, Math.max(earliest.get(edge.to) ?? minimum, minimum))
    }
  }
  return { ...plan, tasks: Array.from(tasks.values()) }
}
