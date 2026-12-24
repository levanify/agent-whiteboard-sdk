import type { Viewport, Vote } from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'
import { IconPress, Press } from '../controls/press.tsx'
import { phrase } from '../language/phrase.ts'
import type { Together } from '../together.ts'
import type { WorldFrame } from './frame-properties.tsx'
import { kindOf } from './telling.ts'
import { wordsIn } from './tree.ts'

/** A vote that an editor is still putting together. */
export interface VoteSetup {
  readonly frames: readonly string[]
  readonly each: number
}
type Ask = (work: Promise<string | undefined>) => void
const count = (votes: readonly string[], frame: string): number => votes.filter((one) => one === frame).length
const words = (votes: number): string => phrase('{count} vote|{count} votes', { count: votes })
const nameOf = (frame: WorldFrame | undefined): string =>
  frame === undefined
    ? phrase('Deleted')
    : (wordsIn(frame, new Map()) ?? phrase('A {kind}', { kind: kindOf(frame) })).slice(0, 60)

export function VoteStart({
  setup,
  change,
  visible,
  together,
  ask,
}: {
  readonly setup: VoteSetup
  readonly change: (setup: VoteSetup | undefined) => void
  readonly visible: readonly WorldFrame[]
  readonly together: Together
  readonly ask: Ask
}): ReactNode {
  const { frames, each } = setup
  return (
    <form
      className="ao-together-card"
      aria-label={phrase('Start a vote')}
      onSubmit={(event) => {
        event.preventDefault()
        ask(together.startVote(frames, each))
        change(undefined)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') change(undefined)
      }}
    >
      {phrase('Tick the frames to vote on')}
      <Press
        says={phrase('All in sight')}
        onPress={() => change({ ...setup, frames: visible.slice(0, 200).map((frame) => frame.id) })}
      />
      <label>
        {phrase('Votes each')}{' '}
        <input
          autoFocus
          className="ao-input"
          type="number"
          min={1}
          max={20}
          value={each}
          onChange={(event) =>
            change({ ...setup, each: Math.max(1, Math.min(20, Math.round(event.currentTarget.valueAsNumber || 1))) })
          }
        />
      </label>
      <button type="submit" className="ao-press" data-look="main" disabled={frames.length === 0}>
        {phrase('Start the vote ({frames})', { frames: frames.length })}
      </button>
      <IconPress icon="close" says={phrase('Do not vote')} onPress={() => change(undefined)} />
    </form>
  )
}

export function VoteBar({
  vote,
  frames,
  together,
  runs,
  votes,
  ask,
}: {
  readonly vote: Vote
  readonly frames: ReadonlyMap<string, WorldFrame>
  readonly together: Together
  readonly runs: boolean
  readonly votes: boolean
  readonly ask: Ask
}): ReactNode {
  if (vote.state === 'open') {
    const left = vote.each - vote.mine.filter((frame) => frames.has(frame)).length
    return (
      <div className="ao-together-card">
        <b>{votes ? phrase('{count} vote left|{count} votes left', { count: left }) : phrase('A vote is open')}</b>
        <span className="ao-quiet">
          {phrase('{count} person has voted|{count} people have voted', { count: vote.voted })}
        </span>
        {runs ? (
          <Press says={phrase('Close the vote')} look="plain" onPress={() => ask(together.closeVote(vote.id))} />
        ) : null}
      </div>
    )
  }
  return (
    <section className="ao-together-card ao-vote-totals" aria-label={phrase('Results of the vote')}>
      <b>{phrase('Results')}</b>
      <ol>
        {vote.totals.slice(0, 5).map(({ frame, votes }) => (
          <li key={frame}>
            <span>{nameOf(frames.get(frame))}</span> <b>{votes}</b>
          </li>
        ))}
      </ol>
      {runs ? (
        <IconPress icon="close" says={phrase('Clear the vote')} onPress={() => ask(together.clearVote(vote.id))} />
      ) : null}
    </section>
  )
}

/** A mark on each frame of the vote: to tick it, to vote for it, or with what it got. */
export function VoteMarks({
  vote,
  setup,
  change,
  frames,
  viewport,
  votes,
  there,
  together,
  ask,
}: {
  readonly vote: Vote | null
  readonly setup: VoteSetup | undefined
  readonly change: (setup: VoteSetup) => void
  readonly frames: readonly WorldFrame[]
  readonly viewport: Viewport
  readonly votes: boolean
  /** All frames of the board, in sight or not. */
  readonly there: ReadonlyMap<string, WorldFrame>
  readonly together: Together
  readonly ask: Ask
}): ReactNode {
  const { zoom } = viewport.camera
  const mark = (frame: WorldFrame): ReactNode => {
    const says = nameOf(frame)
    if (setup !== undefined) {
      const isIn = setup.frames.includes(frame.id)
      return (
        <input
          type="checkbox"
          aria-label={phrase('Vote on {says}', { says })}
          checked={isIn}
          onChange={() =>
            change({
              ...setup,
              frames: isIn ? setup.frames.filter((id) => id !== frame.id) : [...setup.frames, frame.id].slice(0, 200),
            })
          }
        />
      )
    }
    if (vote === null || !vote.frames.includes(frame.id)) return null
    if (vote.state === 'closed') {
      const got = vote.totals.find((one) => one.frame === frame.id)?.votes ?? 0
      return <b data-first={got > 0 && got === vote.totals[0]?.votes ? 'yes' : undefined}>{words(got)}</b>
    }
    if (!votes) return null
    const mine = count(vote.mine, frame.id),
      // Votes on a frame that is gone by now can be given again.
      kept = vote.mine.filter((id) => there.has(id))
    return (
      <>
        {mine === 0 ? null : (
          <>
            <IconPress
              icon="minus"
              says={phrase('Take a vote from {says}', { says })}
              onPress={() => ask(together.cast(vote.id, kept.toSpliced(kept.indexOf(frame.id), 1)))}
            />
            <b>{mine}</b>
          </>
        )}
        <IconPress
          icon="plus"
          says={phrase('Vote for {says}', { says })}
          off={kept.length >= vote.each}
          onPress={() => ask(together.cast(vote.id, [...kept, frame.id]))}
        />
      </>
    )
  }
  return frames.map((frame) => {
    const shown = mark(frame)
    return shown === null ? null : (
      <span
        key={frame.id}
        className="ao-vote-mark"
        style={{
          left: (frame.x + frame.width - viewport.region.left) * zoom,
          top: (frame.y + frame.height - viewport.region.top) * zoom,
        }}
      >
        {shown}
      </span>
    )
  })
}
