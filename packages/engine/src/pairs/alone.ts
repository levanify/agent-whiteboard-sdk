import { board } from '../index.ts'
import type { RawEdit } from '../kernel/define/edit.ts'
import type { Kind } from './kinds.ts'
import { ask, crowded, falseReason, opened, refusal, said, saved, takeBack } from './walk.ts'

/**
 * One edit on a board with this kind of frame. It works or is refused with a reason that is true. A board that changed
 * opens again, is the same for everybody who gets the change, and undo and redo give exactly the boards before and after.
 */
export function problemsOf(kind: Kind, edits: Iterable<RawEdit>, areExamples = true) {
  const start = saved(kind),
    before = said(opened(start)),
    problems: string[] = []
  for (const edit of edits) {
    const wrong = (what: string) => problems.push(`${JSON.stringify(edit)}: ${what}`)
    try {
      const file = opened(start),
        change = ask(file, [edit]),
        no = refusal(change)
      if (no !== undefined) {
        const reasons = board.edits.find(({ name }) => name === edit.edit)?.refuses as readonly string[] | undefined,
          odd = falseReason(no, [edit], before, areExamples)
        if (odd !== undefined) wrong(`${odd}. ${no.refused}: ${no.message}`)
        if (no.refused === 'changed_since') wrong(`Nobody else changed anything. ${no.message}`)
        if (no.refused !== 'invalid' && !reasons?.includes(no.refused))
          wrong(`It does not say it refuses ${no.refused}`)
        if (said(file) !== before) wrong('Refused, but the board changed')
        continue
      }
      if (!('undo' in change)) continue
      const after = said(file)
      for (const two of crowded(file)) wrong(two)
      if (said(opened(file.save())) !== after) wrong('The saved board opens as another one')
      const other = opened(start)
      other.replay(change)
      if (said(other) !== after) wrong('Others get another board')
      const back = takeBack(file, change)
      if (!('undo' in back)) {
        wrong(`Undo is refused. ${back.message}`)
        continue
      }
      if (said(file) !== before) wrong('Undo gives another board')
      const again = takeBack(file, back)
      if (!('undo' in again)) wrong(`Redo is refused. ${again.message}`)
      else if (said(file) !== after) wrong('Redo gives another board')
    } catch (problem) {
      wrong(problem instanceof Error ? (problem.stack ?? problem.message).slice(0, 600) : String(problem))
    }
  }
  return problems
}
