import { refuse } from '../../kernel/define/refusal.ts'
import { ordinal } from '../../model/calendar.ts'
import type { Notes } from '../notes.ts'
import { called, isSpoken, linesOf, type No, type Opened, strange, wrong } from './source.ts'
import { wordsOf } from './words.ts'

export interface ReadPlan {
  readonly kind: 'plan'
  readonly title: string | undefined
  /** Days are counted from 1970. The last day belongs to the task. */
  readonly tasks: readonly { readonly label: string; readonly first: number; readonly last: number }[]
  /** Which task waits for which, by their places in the list. */
  readonly links: readonly { readonly from: number; readonly to: number }[]
}
const most = 500,
  /** No task here is longer than about a hundred years. */
  mostDays = 40_000,
  /** Days counted for one schedule, where some are left out. */
  mostSteps = 1_000_000
const known = 'A gantt takes tasks such as Design :a1, 2026-07-01, 5d and Build :after a1, 2w, with section and title'
const marks = new Set(['active', 'done', 'crit', 'milestone', 'vert'])
const quiet: Readonly<Record<string, string>> = {
  ...{
    axisFormat: 'How the dates are written',
    tickInterval: 'How the dates are written',
    topAxis: 'How the dates are written',
  },
  ...{ todayMarker: 'The line for today', displayMode: 'The way tasks share rows', click: 'A click on a task' },
}
const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

/** Reads dates as dateFormat says, or nothing where it has other parts than numbers for years, months, days and times. */
function dateReader(format: string): ((written: string) => number | undefined) | undefined {
  const parts: string[] = []
  const pattern = format.trim().replace(/YYYY|YY|MM?|DD?|HH?|mm|ss|[^\w\s/.:-]|\w|[.]/g, (part) => {
    if (part === '.') return '\\.'
    if (/^(?:YYYY|YY|MM?|DD?|HH?|mm|ss)$/.test(part)) {
      parts.push(part)
      return part === 'YYYY' ? '(\\d{4})' : '(\\d{1,2})'
    }
    parts.push('?')
    return ''
  })
  // The same part twice says nothing, and many of them would take very long to match.
  if (new Set(parts).size !== parts.length) return undefined
  if (parts.includes('?') || !parts.some((part) => part.startsWith('Y')) || !parts.some((part) => part.startsWith('M')))
    return undefined
  const expected = new RegExp(`^${pattern}$`)
  return (written) => {
    const found = expected.exec(written)
    if (found === null) return undefined
    const numbers = new Map(parts.map((part, i) => [part[0] === 'm' ? 'minute' : part[0], Number(found[i + 1])])),
      year = numbers.get('Y') ?? 0,
      two = (n: number) => String(n).padStart(2, '0')
    const text = `${String(year < 100 ? year + 2000 : year).padStart(4, '0')}-${two(numbers.get('M') ?? 1)}-${two(numbers.get('D') ?? 1)}`,
      day = ordinal(text)
    if (!Number.isFinite(day) || new Date(day * 86_400_000).toISOString().slice(0, 10) !== text) return undefined
    return day + (numbers.get('H') ?? 0) / 24 + (numbers.get('minute') ?? 0) / 1440
  }
}
const lengths: Readonly<Record<string, number>> = {
  ms: 1 / 86_400_000,
  s: 1 / 86_400,
  m: 1 / 1440,
  h: 1 / 24,
  d: 1,
  w: 7,
  M: 30,
  y: 365,
}

interface Task {
  readonly line: string
  readonly label: string
  readonly id: string | undefined
  readonly start: string | undefined
  readonly end: string
}
export function readGantt({ body, title }: Opened, notes: Notes): ReadPlan | No {
  let name = title,
    section = '',
    dateOf = dateReader('YYYY-MM-DD'),
    isInclusive = false,
    restDays = ['saturday', 'sunday']
  const tasks: Task[] = [],
    excluded = new Set<string>()
  for (const line of linesOf(body).map((one) => one.trim())) {
    if (isSpoken(line, notes)) continue
    const [word = '', ...others] = line.split(/\s+/),
      said = others.join(' ')
    const isTask = line.includes(':')
    if (word === 'title') name = wordsOf(said, notes)?.label ?? name
    else if (word === 'section') section = wordsOf(said, notes)?.label.replaceAll('\n', ' ') ?? ''
    else if (word === 'dateFormat') {
      dateOf = dateReader(said)
      if (dateOf === undefined)
        return wrong(line, 'A schedule has whole days. Write their dates as dateFormat YYYY-MM-DD')
    } else if (word === 'excludes' || word === 'includes') {
      const days = said.toLowerCase().split(/[\s,]+/)
      for (const day of days) if (word === 'excludes') excluded.add(day)
      if (word === 'includes') for (const day of days) excluded.delete(day)
    } else if (word === 'weekend') restDays = said === 'friday' ? ['friday', 'saturday'] : restDays
    else if (word === 'inclusiveEndDates') isInclusive = true
    else if (Object.hasOwn(quiet, word) && (!isTask || word !== line.split(':')[0]?.trim()))
      notes.add(quiet[word] ?? '')
    else {
      const at = line.indexOf(':')
      if (at < 0) return strange(line, known)
      const parts = line
          .slice(at + 1)
          .split(',')
          .map((one) => one.trim()),
        plain = parts.filter((one) => !marks.has(one)),
        label = wordsOf(line.slice(0, at), notes)?.label.replaceAll('\n', ' ')
      if (plain.length !== parts.length) notes.add('Whether a task is done, active, critical or a milestone')
      const end = plain.at(-1)
      if (label === undefined || end === undefined || end === '' || plain.length > 3) return strange(line, known)
      tasks.push({
        ...{ line, end, label: section === '' ? label : `${section}: ${label}` },
        id: plain.length === 3 ? plain[0] : undefined,
        start: plain.length === 1 ? undefined : plain.at(-2),
      })
      if (tasks.length > most) return refuse('invalid', `A schedule has at most ${most} tasks`)
    }
  }
  if (tasks.length === 0) return refuse('invalid', 'Write at least one task, such as Design :2026-07-01, 5d')
  if (dateOf === undefined) return strange('dateFormat', known)
  const readDate = dateOf
  const offWeekdays = new Set<number>(),
    offDays = new Set<number>()
  for (const day of excluded)
    if (day === 'weekends') for (const one of restDays) offWeekdays.add(weekdays.indexOf(one))
    else if (weekdays.includes(day)) offWeekdays.add(weekdays.indexOf(day))
    else {
      const at = readDate(day)
      if (at !== undefined) offDays.add(Math.floor(at))
    }
  if (offWeekdays.size === 7) return refuse('invalid', 'Leave at least one day of the week out of excludes')
  // The first of January 1970 was a Thursday.
  const isExcluded = (day: number) =>
    offWeekdays.has((((Math.floor(day) + 4) % 7) + 7) % 7) || offDays.has(Math.floor(day))
  let stepsLeft = mostSteps
  /** So many days after a day, not counting those that nobody works on. Nothing if that takes too long to count. */
  const after = (start: number, days: number): number | undefined => {
    if (offWeekdays.size + offDays.size === 0) return start + days
    let left = days,
      day = start
    while (left > 0) {
      if (--stepsLeft < 0) return undefined
      const step = isExcluded(day) ? 1 : Math.min(1, left)
      if (!isExcluded(day)) left -= step
      day += step
    }
    return day
  }
  const byId = new Map(tasks.flatMap((task, i) => (task.id === undefined ? [] : [[task.id, i] as const]))),
    spans = new Map<number, { readonly start: number; readonly end: number }>(),
    links: { from: number; to: number }[] = []
  /** The others that a start or an end names, as in after a b. */
  const namesIn = (written: string | undefined, word: string) =>
    written?.startsWith(`${word} `) === true ? written.slice(word.length).trim().split(/\s+/) : undefined
  let hasTimes = false
  const spanOf = (
    i: number,
    { start, end, line }: Task,
  ): { readonly start: number; readonly end: number } | No | undefined => {
    const befores = namesIn(start, 'after')
    let from: number | undefined
    if (befores !== undefined) {
      const missing = befores.find((id) => !byId.has(id))
      if (missing !== undefined) return wrong(line, `There is no task ${called(missing)} to wait for`)
      const ends = befores.map((id) => spans.get(byId.get(id) ?? -1)?.end)
      if (ends.includes(undefined)) return undefined
      from = Math.max(...ends.map((one) => one ?? 0))
    } else if (start === undefined) {
      if (i === 0) return wrong(line, 'Give the first task the day it starts')
      from = spans.get(i - 1)?.end
      if (from === undefined) return undefined
    } else {
      from = readDate(start)
      if (from === undefined) return wrong(line, 'Write the dates as dateFormat says')
    }
    const [, count, unit = ''] = /^(\d{1,6}(?:\.\d{1,6})?)(ms|[smhdwMy])$/.exec(end) ?? [],
      untils = namesIn(end, 'until')
    if (/^(?:ms|[smh])$/.test(unit)) hasTimes = true
    if (count !== undefined) {
      const days = Number(count) * (lengths[unit] ?? 1)
      const last = days > mostDays ? undefined : after(from, days)
      return last === undefined ? wrong(line, 'Make the tasks shorter') : { start: from, end: last }
    }
    if (untils !== undefined) {
      const missing = untils.find((id) => !byId.has(id))
      if (missing !== undefined) return wrong(line, `There is no task ${called(missing)} to go on until`)
      const starts = untils.map((id) => spans.get(byId.get(id) ?? -1)?.start)
      return starts.includes(undefined) ? undefined : { start: from, end: Math.min(...starts.map((one) => one ?? 0)) }
    }
    const last = readDate(end)
    if (last === undefined) return strange(line, known)
    return { start: from, end: last + (isInclusive ? 1 : 0) }
  }
  // Tasks can wait for others that are written below them.
  for (let before = -1; before < spans.size && spans.size < tasks.length; ) {
    before = spans.size
    for (const [i, task] of tasks.entries()) {
      if (spans.has(i)) continue
      const span = spanOf(i, task)
      if (span === undefined) continue
      if ('refused' in span) return span
      spans.set(i, span)
    }
  }
  const stuck = tasks.find((_task, i) => !spans.has(i))
  if (stuck !== undefined) return wrong(stuck.line, 'These tasks wait for each other in a circle')
  if (hasTimes || [...spans.values()].some(({ start }) => start % 1 !== 0))
    notes.once('The time of day, as a schedule has whole days')
  const days = tasks.map(({ label }, i) => {
    const { start = 0, end = 0 } = spans.get(i) ?? {},
      first = Math.floor(start + 1e-6)
    return { label, first, last: Math.max(first, Math.ceil(end - 1e-6) - 1) }
  })
  for (const [to, { start }] of tasks.entries())
    for (const id of new Set(namesIn(start, 'after'))) {
      const from = byId.get(id) ?? -1
      if ((days[from]?.last ?? Infinity) < (days[to]?.first ?? 0)) links.push({ from, to })
      else notes.add('The line between two tasks on the same day')
    }
  return { kind: 'plan', title: name, tasks: days, links }
}
