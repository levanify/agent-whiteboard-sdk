import type { Change, LiveEvent } from '@agent-whiteboard/engine'
import { Effect, Latch, Stream } from 'effect'
import { queued } from '../rules/line.ts'

export interface Line<E> {
  /** Must not be called with a change before it is saved. */
  readonly put: (event: LiveEvent) => void
  /** Nothing more is said, and not why: whoever listens connects again. */
  readonly end: () => void
  /** For one reader. It ends after `closed`. */
  readonly events: Stream.Stream<LiveEvent, E>
}

/**
 * What one window still has to hear. A reader can be slow or start far behind, so changes do not wait here: they
 * are read one at a time, when the reader has taken the one before.
 */
export function makeLine<E>(
  after: number,
  changeAfter: (revision: number) => Effect.Effect<Change | undefined, E>,
): Line<E> {
  const news = Latch.makeUnsafe(false)
  let queue: readonly LiveEvent[] = [],
    sent = after,
    newest: Change | undefined,
    isBehind = true,
    isChangesTurn = false,
    isClosed = false,
    isOver = false

  /** Changes and all else take turns, so that neither waits for the end of the other. */
  const change = Effect.suspend(() => {
    if (!isBehind || isClosed || (!isChangesTurn && queue.length > 0)) return Effect.succeed(undefined)
    isChangesTurn = false
    // Before the change is read, because one that comes meanwhile sets it again.
    isBehind = false
    const known = newest
    return (known?.revision === sent + 1 ? Effect.succeed(known) : changeAfter(sent)).pipe(
      // Whether there is one is as open as before.
      Effect.onError(() =>
        Effect.sync(() => {
          isBehind = true
        }),
      ),
      Effect.map((found) => {
        if (found === undefined) {
          if (!isBehind) newest = undefined
          return undefined
        }
        isBehind = true
        // The end came while it was read, and nothing goes after that.
        if (isClosed) return undefined
        sent = found.revision
        return { kind: 'changed' as const, change: found }
      }),
    )
  })
  const other = (): LiveEvent | undefined => {
    const [event, ...rest] = queue
    isChangesTurn = true
    queue = rest
    return event
  }
  const next = Effect.gen(function* () {
    while (!isOver) {
      news.closeUnsafe()
      const event = (yield* change) ?? other()
      if (event !== undefined) return event
      if (!isBehind || isClosed) yield* news.await
    }
    return undefined
  })
  return {
    put: (event) => {
      if (event.kind === 'changed') {
        newest = event.change
        isBehind = true
      } else queue = queued(queue, event)
      if (event.kind === 'closed') isClosed = true
      news.openUnsafe()
    },
    end: () => {
      isOver = true
      news.openUnsafe()
    },
    events: Stream.unfold(undefined, () =>
      Effect.map(next, (event) => (event === undefined ? undefined : ([event, undefined] as const))),
    ).pipe(Stream.takeUntil(({ kind }) => kind === 'closed')),
  }
}
