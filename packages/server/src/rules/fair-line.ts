import { type Refusal, refuse } from '@agent-whiteboard/engine'

const mostWaiting = 20,
  mostEach = 3

/** Jobs that wait. People take turns, however many jobs each of them has waiting. */
export interface FairLine<Job> {
  /** Whose job is being done. */
  readonly serving: string | undefined
  /** The jobs of each person. Whose turn it is comes first, and nobody is here without a job. */
  readonly waiting: ReadonlyMap<string, readonly Job[]>
}
export const emptyLine: FairLine<never> = { serving: undefined, waiting: new Map() }

/** The line with one more job, or why it is too long for this person. */
export function joinLine<Job>({ serving, waiting }: FairLine<Job>, person: string, job: Job): FairLine<Job> | Refusal {
  const own = waiting.get(person) ?? [],
    all = [...waiting.values()].reduce((sum, jobs) => sum + jobs.length, 0)
  if (own.length + (serving === person ? 1 : 0) >= mostEach)
    return refuse(
      'too_many',
      `${mostEach} of your pictures, files and checks are still being made. Wait for them first`,
    )
  if (all >= mostWaiting)
    return refuse('too_many', 'Many people are waiting for pictures, files and checks. Ask again in a few seconds')
  return { serving, waiting: new Map(waiting).set(person, [...own, job]) }
}

/** When a job is done: the next one, if there is one, and the line without it. */
export function nextInLine<Job>({ serving, waiting }: FairLine<Job>): readonly [Job | undefined, FairLine<Job>] {
  const later = new Map(waiting),
    own = serving === undefined ? undefined : later.get(serving)
  if (serving !== undefined && own !== undefined) {
    // Behind everybody else who is waiting, with what has come in meanwhile.
    later.delete(serving)
    later.set(serving, own)
  }
  for (const [person, [job, ...more]] of later) {
    if (more.length === 0) later.delete(person)
    else later.set(person, more)
    return [job, { serving: person, waiting: later }]
  }
  return [undefined, { serving: undefined, waiting: later }]
}

/** The line without a job that nobody waits for any more. */
export function leaveLine<Job>({ serving, waiting }: FairLine<Job>, person: string, job: Job): FairLine<Job> {
  const later = new Map(waiting),
    own = (waiting.get(person) ?? []).filter((one) => one !== job)
  if (own.length === 0) later.delete(person)
  else later.set(person, own)
  return { serving, waiting: later }
}
