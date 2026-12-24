import { type Timer, timerLingers } from '@agent-whiteboard/engine'
import { type ReactNode, useState, useSyncExternalStore } from 'react'
import { IconPress, Press } from '../controls/press.tsx'
import { phrase } from '../language/phrase.ts'
import type { Together } from '../together.ts'

const everySecond = (go: () => void): (() => void) => {
  const timer = setInterval(go, 250)
  return () => clearInterval(timer)
}
const asClock = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

/** The server says what was left, and this counts on from there, so no two clocks have to agree. */
export function TimerLeft({
  timer,
  heard,
  together,
  runs,
  ask,
}: {
  readonly timer: Timer
  readonly heard: number
  readonly together: Together
  readonly runs: boolean
  readonly ask: (work: Promise<string | undefined>) => void
}): ReactNode {
  const seconds = useSyncExternalStore(everySecond, () =>
    Math.ceil((timer.left - (timer.running ? Date.now() - heard : 0)) / 1000),
  )
  if (seconds * 1000 < -timerLingers) return null
  const isUp = seconds <= 0
  return (
    <div className="ao-together-card ao-timer" data-up={isUp ? 'yes' : undefined}>
      <span role="timer" aria-label={phrase('Timer started by {byName}', { byName: timer.byName })}>
        {isUp ? phrase('Time is up') : asClock(seconds)}
      </span>
      {!runs ? null : (
        <>
          {isUp ? null : (
            <IconPress
              icon={timer.running ? 'pause' : 'play'}
              says={timer.running ? phrase('Pause the timer') : phrase('Go on with the timer')}
              onPress={() => ask(together.timer(timer.running ? 'pause' : 'resume'))}
            />
          )}
          <IconPress icon="close" says={phrase('Stop the timer')} onPress={() => ask(together.timer('stop'))} />
        </>
      )}
    </div>
  )
}
export function TimerControls({ start }: { readonly start: (seconds: number) => void }): ReactNode {
  const [minutes, setMinutes] = useState('5')
  const seconds = Math.round(Number(minutes) * 60)
  return (
    <form
      className="ao-others-more"
      aria-label={phrase('Start a timer')}
      onSubmit={(event) => {
        event.preventDefault()
        if (seconds >= 1 && seconds <= 24 * 60 * 60) start(seconds)
      }}
    >
      {[1, 3, 10].map((one) => (
        <Press key={one} says={phrase('{one} min', { one })} onPress={() => start(one * 60)} />
      ))}
      <input
        autoFocus
        className="ao-input"
        type="number"
        min="0.5"
        max="1440"
        step="0.5"
        aria-label={phrase('Minutes')}
        value={minutes}
        onChange={(event) => setMinutes(event.currentTarget.value)}
      />
      <button type="submit" className="ao-press" data-look="main">
        {phrase('Start@timer')}
      </button>
    </form>
  )
}
