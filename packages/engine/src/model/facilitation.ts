import { z } from 'zod'
import { refuse } from '../kernel/define/refusal.ts'

const names = z
  .array(z.string().min(1).max(200))
  .min(1)
  .refine((list) => new Set(list).size === list.length)
export function vote(participants: readonly string[], options: readonly string[], allocation: number) {
  const people = names.safeParse(participants),
    choices = names.safeParse(options)
  if (
    !people.success ||
    !choices.success ||
    !Number.isSafeInteger(allocation) ||
    allocation < 1 ||
    allocation > choices.data.length
  ) {
    return refuse('invalid', 'Choose distinct participants and options and a valid vote allocation')
  }
  const allowed = new Set(people.data),
    counts = new Map(choices.data.map((option) => [option, 0]))
  const ballots = new Map<string, string>()
  let closed = false
  return Object.freeze({
    cast: (actor: string, ballot: readonly string[]) => {
      if (closed || !allowed.has(actor))
        return refuse('not_allowed', 'Only invited participants may vote in an open poll')
      const selection = names.safeParse(ballot)
      if (
        !selection.success ||
        selection.data.length > allocation ||
        selection.data.some((option) => !counts.has(option))
      ) {
        return refuse('invalid', 'Choose distinct options within the allocation')
      }
      const encoded = JSON.stringify(selection.data.sort())
      const previous = ballots.get(actor)
      if (previous !== undefined)
        return previous === encoded ? true : refuse('changed_since', 'This participant has already voted')
      ballots.set(actor, encoded)
      for (const option of selection.data) counts.set(option, (counts.get(option) ?? 0) + 1)
      return true
    },
    close: () => {
      closed = true
    },
    results: () =>
      closed
        ? Array.from(counts, ([option, count]) => ({ option, count }))
        : refuse('not_allowed', 'Close the poll to see totals'),
  })
}

type TimerState =
  { readonly running: true; readonly deadline: number } | { readonly running: false; readonly remaining: number }
export function timer(start: number, duration: number) {
  const invalid = () => refuse('invalid', 'Use increasing integer times and a valid timer transition')
  if (
    !Number.isSafeInteger(start) ||
    start < 0 ||
    !Number.isSafeInteger(duration) ||
    duration <= 0 ||
    !Number.isSafeInteger(start + duration)
  )
    return invalid()
  let state: TimerState = { running: true, deadline: start + duration }
  let last = start
  function read(now: number) {
    if (!Number.isSafeInteger(now) || now < last) return invalid()
    last = now
    if (state.running && now >= state.deadline) state = { running: false, remaining: 0 }
    return state.running ? { ...state, remaining: state.deadline - now } : { ...state }
  }
  return Object.freeze({
    read,
    pause: (now: number) => {
      const current = read(now)
      if ('refused' in current || !current.running) return invalid()
      state = { running: false, remaining: current.remaining }
      return read(now)
    },
    resume: (now: number) => {
      const current = read(now)
      if (
        'refused' in current ||
        current.running ||
        current.remaining === 0 ||
        !Number.isSafeInteger(now + current.remaining)
      )
        return invalid()
      state = { running: true, deadline: now + current.remaining }
      return read(now)
    },
    stop: (now: number) => {
      const current = read(now)
      if ('refused' in current) return current
      state = { running: false, remaining: 0 }
      return read(now)
    },
  })
}
