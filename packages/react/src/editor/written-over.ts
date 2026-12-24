import { phrase } from '../language/phrase.ts'

/** What a text was when somebody began to write on it, what it is now, and what they want it to be. */
interface Written {
  /** What this person last heard of. Nothing if they know that the frame is gone. */
  readonly opened: string | undefined
  /** Nothing once somebody deleted the frame. */
  readonly now: string | undefined
  readonly mine: string
}
/** How writing ends: nothing to do, their words go on the board, or somebody else was there first and they decide. */
export function endOf({ opened, now, mine }: Written): 'nothing' | 'write' | 'ask' {
  if (mine === opened || mine === now) return 'nothing'
  return now === opened ? 'write' : 'ask'
}
export const askToReplace = (now: string | undefined): string =>
  now === undefined
    ? phrase(
        'Somebody else deleted this while you were writing. Press Enter again to put your words on a new note, or Escape to let them go',
      )
    : now.trim() === ''
      ? phrase(
          'Somebody else emptied this while you were writing. Press Enter again to put your words in its place, or Escape to leave it',
        )
      : phrase(
          'Somebody else wrote “{words}” here while you were writing. Press Enter again to put your words in its place, or Escape to leave it',
          { words: now.length > 80 ? `${now.slice(0, 80)}…` : now },
        )
export const mayNotKeep = (): string =>
  phrase('You may no longer change this board, so your words are not on it. Copy them, then press Escape')
