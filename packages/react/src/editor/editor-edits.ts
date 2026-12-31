import type { BoardReader, FileHost } from '@agent-whiteboard/engine'
import type { Herald } from '../controls/herald.ts'
import { phrase } from '../language/phrase.ts'
import { reasonOf } from '../language/refusals.ts'
import type { OwnNote } from '../private-writing.ts'
import type { Together } from '../together.ts'
import type { Controls } from './frame-properties.tsx'
import { doneNews } from './news.ts'
import { keptPrivate } from './private-notes.tsx'

/** As many edits as the server takes in one change. */
const mostEdits = 1_000
interface Outside {
  readonly host: FileHost<BoardReader>
  readonly together: Together | undefined
  readonly can: Controls['can']
  readonly say: Herald['say']
  readonly called: Parameters<typeof doneNews>[2]
  readonly issue: (says: string | undefined) => void
  readonly startSecret: (note: OwnNote) => void
}
/** Changes the board, and tells how that went. While notes are private, new notes stay with the person who writes them. */
export function useSending({ host, together, can, say, called, issue, startSecret }: Outside): Controls['send'] {
  'use memo'
  return (all, message, since) => {
    let edits = all
    if (together !== undefined && together.view().meeting.round !== null && all.every(({ edit }) => can(edit))) {
      const { notes, others } = keptPrivate(all),
        [note, another] = notes
      for (const one of notes) together.privately.write(one)
      if (note?.words === '' && another === undefined) startSecret(note)
      else together.privately.settle()
      if (notes.length > 0) say(phrase('A private note|{count} private notes', { count: notes.length }), 'done')
      if (notes.length > 0 && others.length === 0) return true
      edits = others
    }
    if (!edits.every(({ edit }) => can(edit))) return false
    if (edits.length > mostEdits) {
      issue(phrase('Change at most {mostEdits} things at a time', { mostEdits }))
      return false
    }
    const failure = host.edit(edits, message, since)
    issue(failure && reasonOf(failure.refusal))
    if (failure === undefined) say(doneNews(edits, message, called), 'done')
    return failure === undefined
  }
}
/** Takes a change back, or makes it again. The host says itself why something could not be undone. */
export function step(host: FileHost<BoardReader>, way: 'undo' | 'redo', say: Herald['say']): void {
  const before = host.view().notices.at(-1)?.id
  void host[way]().then(() => {
    if (host.view().notices.at(-1)?.id === before) say(way === 'undo' ? phrase('Undone') : phrase('Done again'), 'done')
  })
}
