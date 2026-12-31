import { type LiveBoard, perLanguage, phrase } from '@agent-whiteboard/react'

export const ended = perLanguage(
  () =>
    ({
      deleted: phrase('This board was deleted.'),
      no_access: phrase('You no longer have access to this board.'),
      signed_out: phrase('You are signed out. Sign in again to go on.'),
      too_many_windows: phrase('You have too many boards open. Close some of the windows and open this one again.'),
      newer: phrase('The whiteboard was updated. Load this page again to go on.'),
    }) as const,
)

type View = Pick<ReturnType<LiveBoard['view']>, 'closed' | 'connected' | 'waiting'>
/** What stands beside the name of the board. `isSafe` says that this browser keeps what is not sent yet. */
export function stateOf({ closed, connected, waiting }: View, isSafe: boolean): string {
  return closed !== undefined
    ? phrase('Closed')
    : !connected
      ? waiting === 0
        ? phrase('Offline')
        : isSafe
          ? phrase('Offline · {count} not saved yet, kept in this browser', { count: waiting })
          : phrase('Offline · {count} not saved yet. This browser cannot keep them, so leave this page open', {
              count: waiting,
            })
      : waiting > 0
        ? phrase('Saving')
        : phrase('Saved')
}
/** Why the board is closed, and what that means for changes that are not sent yet. */
export function lostOf({ closed, waiting }: Pick<View, 'closed' | 'waiting'>, isSafe: boolean): string | undefined {
  return closed === undefined || waiting === 0
    ? closed && ended[closed]
    : closed === 'too_many_windows' || closed === 'newer'
      ? isSafe
        ? phrase(
            '{ended} {count} change not saved yet. This browser keeps them and sends them when you open the board again.|{ended} {count} changes not saved yet. This browser keeps them and sends them when you open the board again.',
            { ended: ended[closed], count: waiting },
          )
        : phrase(
            '{ended} {count} change not saved yet. This browser cannot keep them.|{ended} {count} changes not saved yet. This browser cannot keep them.',
            { ended: ended[closed], count: waiting },
          )
      : phrase(
          '{ended} {count} change made here could not be saved.|{ended} {count} changes made here could not be saved.',
          { ended: ended[closed], count: waiting },
        )
}
