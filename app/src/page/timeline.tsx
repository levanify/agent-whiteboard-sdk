import { Icon, phrase } from '@agent-whiteboard/react'
import type { ReactNode } from 'react'
import { clock, day } from './parts.tsx'
import type { Moment } from './server.ts'
import { sittings } from './sittings.ts'

/** All changes, put together by who made them and when. */
export function Timeline({
  moments,
  names,
  at,
  other,
  choose,
}: {
  readonly moments: readonly Moment[]
  readonly names: ReadonlyMap<number, string>
  readonly at: number
  readonly other: number | undefined
  readonly choose: (revision: number) => void
}): ReactNode {
  const takenBack = new Set(moments.flatMap((moment) => moment.undoes))
  return sittings(moments).map(({ byName, isAgent, moments }) => {
    const newest = moments[0]
    if (newest === undefined) return null
    return (
      <section key={newest.id} className="aw-sitting">
        <h3>
          {isAgent ? <Icon name="robot" /> : null}
          {byName}
          <span>{day(newest.at)}</span>
        </h3>
        <ol>
          {moments.map(({ id, revision, says, at: made }) => (
            <li key={id}>
              <button
                type="button"
                aria-pressed={revision === at}
                data-compared={revision === other ? true : undefined}
                onClick={() => choose(revision)}
              >
                <span>{says}</span>
                {names.has(revision) ? <b>{names.get(revision)}</b> : null}
                <time dateTime={made}>
                  {takenBack.has(id) ? phrase('taken back · {time}', { time: clock(made) }) : clock(made)}
                </time>
              </button>
            </li>
          ))}
        </ol>
      </section>
    )
  })
}
