import type { BoardReader, FileHost, Meeting } from '@agent-whiteboard/engine'
import { Lifetime } from '../controls/hooks/lifetime.ts'
import { allOf, nameIn, phrase } from '../language/phrase.ts'
import { language } from '../language/speaking.ts'
import { asksToLook, type Peer, type Together } from '../together.ts'
import type { Command } from './frame-properties.tsx'

/** Such as "2 minutes 30 seconds". */
export function duration(milliseconds: number): string {
  const seconds = Math.max(0, Math.round(milliseconds / 1000)),
    hours = Math.floor(seconds / 3600),
    minutes = Math.floor((seconds % 3600) / 60),
    rest = seconds % 60
  return [
    ...(hours === 0 ? [] : [phrase('{count} hour|{count} hours', { count: hours })]),
    ...(minutes === 0 ? [] : [phrase('{count} minute|{count} minutes', { count: minutes })]),
    ...(rest === 0 && seconds > 0 ? [] : [phrase('{count} second|{count} seconds', { count: rest })]),
  ].join(' ')
}

const rounded = (n: number): number => Math.round(n)
/** A change that has a name here is told by it. Whoever hears another language does not hear English in the middle. */
export function isDone(message: string): string {
  const name = nameIn(message)
  return name === message && language() !== 'en' ? phrase('Done') : phrase('Done: {name}', { name })
}

/** That a change is done. Moving and sizing one thing says where it is now, which others can see. */
export function doneNews(edits: readonly Command[], message: string, called: (frame: string) => string): string {
  const [first] = edits
  if (first !== undefined && edits.length === 1) {
    if (first.edit === 'moveFrame')
      return phrase('Moved to {x} across, {y} down', { x: String(rounded(first.x)), y: String(rounded(first.y)) })
    if (first.edit === 'moveCard') {
      if (first.column === null) return phrase('Moved out of the kanban')
      const column = called(first.column)
      return first.before == null
        ? phrase('Moved to {column}, at the end', { column })
        : phrase('Moved to {column}, above {card}', { column, card: called(first.before) })
    }
    if (first.edit === 'moveKanbanColumn')
      return first.before == null
        ? phrase('Moved to the end')
        : phrase('Moved before {column}', { column: called(first.before) })
    if (first.edit === 'resizeFrame' && first.width !== undefined && first.height !== undefined)
      return phrase('{width} wide, {height} high', {
        width: String(rounded(first.width)),
        height: String(rounded(first.height)),
      })
  }
  return isDone(message)
}

/** What the timer and the vote do, when it starts, stops or ends. Not each vote, and not each second. */
export function meetingNews(before: Meeting, after: Meeting, nameOf: (frame: string) => string): readonly string[] {
  const { timer, vote } = after,
    said: string[] = []
  if (timer !== null && before.timer === null) {
    const isFresh = timer.length - timer.left < 3_000
    said.push(
      isFresh
        ? phrase('{byName} started a timer of {time}', { byName: timer.byName, time: duration(timer.length) })
        : phrase('A timer by {byName} has {time} left', { byName: timer.byName, time: duration(timer.left) }),
    )
  } else if (timer !== null && before.timer !== null && timer.running !== before.timer.running && timer.left > 0)
    said.push(
      timer.running
        ? phrase('The timer goes on with {time} left', { time: duration(timer.left) })
        : phrase('The timer is paused with {time} left', { time: duration(timer.left) }),
    )
  else if (timer === null && before.timer !== null) said.push(phrase('The timer is stopped'))
  if (after.round !== null && after.round.byName !== '' && after.round.id !== before.round?.id)
    said.push(
      phrase('{byName} turned private notes on. Others do not see what you write on new notes until all are revealed', {
        byName: after.round.byName,
      }),
    )
  else if (after.round === null && before.round !== null && before.round.id !== '')
    said.push(phrase('The private notes are revealed to everybody'))
  if (vote === null || (vote.id === before.vote?.id && vote.state === before.vote.state)) return said
  if (vote.state === 'open')
    said.push(
      phrase('{byName} started a vote on {frames}. Everybody has {votes}', {
        byName: vote.byName,
        frames: phrase('{count} frame|{count} frames', { count: vote.frames.length }),
        votes: phrase('{count} vote|{count} votes', { count: vote.each }),
      }),
    )
  else {
    const best = vote.totals.filter(({ votes }) => votes > 0).slice(0, 3)
    said.push(
      best.length === 0
        ? phrase('The vote is closed. Nobody voted')
        : phrase('The vote is closed. {results}', {
            results: best
              .map(({ frame, votes }) =>
                phrase('{frame}: {count} vote|{frame}: {count} votes', { frame: nameOf(frame), count: votes }),
              )
              .join(', '),
          }),
    )
  }
  return said
}

type Crowd = ReadonlyMap<string, string>
/** Each person once, however many windows they have. */
const crowdOf = (peers: readonly Peer[], me: string | undefined): Crowd =>
  new Map(
    peers
      .filter(({ id, via }) => via === 'agent' || id !== me)
      .map(({ id, name, via }) => (via === 'agent' ? [`agent ${name}`, name] : [id, name])),
  )
export function crowdNews(before: Crowd | undefined, after: Crowd): readonly string[] {
  const missing = (from: Crowd, there: Crowd) => [...from].filter(([key]) => !there.has(key)).map(([, name]) => name),
    here = missing(after, before ?? new Map()),
    left = before === undefined ? [] : missing(before, after)
  const [came, gone] = [here, left].map((names) => ({ names: allOf(names), count: names.length }))
  return [
    ...(came === undefined || here.length === 0
      ? []
      : [
          before === undefined
            ? phrase('{names} is here|{names} are here', came)
            : phrase('{names} joined|{names} joined', came),
        ]),
    ...(gone === undefined || left.length === 0 ? [] : [phrase('{names} left|{names} left', gone)]),
  ]
}

interface Source {
  readonly host: Pick<FileHost<BoardReader>, 'subscribe' | 'view'>
  readonly together: Pick<Together, 'subscribe' | 'view'> | undefined
  readonly nameOf: (frame: string) => string
  readonly say: (words: string) => void
}
/** Somebody whose page is loaded again leaves and joins within this time, and that is no news. */
const lingers = 3_000

/** Follows what others do that this person would want to hear of. What they change on the board is not said. */
export function follow({ host, together, nameOf, say }: Source): () => void {
  const life = new Lifetime()
  const parts = () => host.view().reader.margin.comments.flatMap((comment) => [comment, ...comment.replies])
  let known = new Set<string>(parts().map(({ id }) => id))
  const talk = (): void => {
    const { reader, me } = host.view()
    if (me === undefined) return
    for (const comment of reader.margin.comments) {
      if (comment.by !== me.id) continue
      for (const reply of comment.replies) {
        // Whoever is mentioned hears of it from the page already.
        const isTold = known.has(reply.id) || reply.by === me.id || reply.mentions?.some(({ id }) => id === me.id)
        if (isTold !== true)
          say(
            phrase('{byName} replied to your comment: {text}', {
              byName: reply.byName,
              text: reply.text.slice(0, 200),
            }),
          )
      }
    }
    known = new Set(parts().map(({ id }) => id))
  }
  life.until(host.subscribe(talk))
  if (together === undefined) return life.close

  let { meeting, asked, following } = together.view(),
    crowd: Crowd | undefined,
    isCounting = false,
    noAlarm = (): void => undefined
  const count = (): void => {
    if (isCounting) return
    isCounting = true
    life.after(lingers, () => {
      isCounting = false
      const now = crowdOf(together.view().peers, host.view().me?.id)
      for (const words of crowdNews(crowd, now)) say(words)
      crowd = now
    })
  }
  const hear = (): void => {
    const now = together.view()
    if (now.meeting !== meeting) {
      for (const words of meetingNews(meeting, now.meeting, nameOf)) say(words)
      const { timer } = now.meeting
      if (timer !== meeting.timer) {
        noAlarm()
        if (timer?.running === true && timer.left > 0)
          noAlarm = life.after(timer.left - (Date.now() - now.heard), () => say(phrase('Time is up')))
      }
      meeting = now.meeting
    }
    if (now.asked !== undefined && now.asked.connection !== asked?.connection) say(asksToLook(now.asked))
    if (now.following?.connection !== following?.connection)
      say(
        now.following === undefined
          ? phrase('You go your own way')
          : phrase('Following {name}. Press Escape to stop', { name: now.following.name }),
      )
    ;({ asked, following } = now)
    count()
  }
  life.until(together.subscribe(hear))
  count()
  return life.close
}
