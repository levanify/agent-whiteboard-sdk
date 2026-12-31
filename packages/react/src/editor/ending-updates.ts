import type { Step } from '../controls/model.ts'
import { askToReplace, endOf, mayNotKeep } from './written-over.ts'

/** What somebody who writes on a frame knows of the others, who can write there too. */
export interface Ending {
  /** The words on the frame that this person knows of. Nothing if they know that the frame is gone. */
  readonly opened: string | undefined
  /** They were told that their words could not go on the board just so. From then on Escape lets them go. */
  readonly told: 'role' | 'others' | undefined
}
export type EndCommand =
  /** Writing is over, and the words go on the board or not. */
  | { readonly _tag: 'Done'; readonly keeps: boolean }
  | { readonly _tag: 'Issue'; readonly says: string | undefined }
  | { readonly _tag: 'FocusField' }
export interface Kept {
  /** What is on the frame now, with its looks. Nothing if somebody deleted it. */
  readonly now: string | undefined
  readonly mine: string
  /** The words that are on the frame now, for the question about them. */
  readonly label: string | undefined
  readonly isEmpty: boolean
  readonly mayWrite: boolean
}
export interface EndMessages {
  readonly Kept: Kept
  readonly Left: Kept
}
const letGo: EndCommand = { _tag: 'Done', keeps: false }
/** Somebody wants to end writing and keep their words. */
export function kept<Model extends Ending>(model: Model, message: Kept): Step<Model, EndCommand> {
  const { now, mine, label, isEmpty, mayWrite } = message,
    end = endOf({ opened: model.opened, now, mine })
  if (end === 'nothing' || (now === undefined && isEmpty)) return [model, [letGo]]
  // Whoever goes on elsewhere after they were told lets the words go.
  if (!mayWrite && model.told === 'role') return [model, [letGo]]
  if (mayWrite && end === 'write') return [model, [{ _tag: 'Done', keeps: true }]]
  return [
    { ...model, told: mayWrite ? 'others' : 'role', opened: now },
    [{ _tag: 'Issue', says: mayWrite ? askToReplace(label) : mayNotKeep() }, { _tag: 'FocusField' }],
  ]
}
/** They leave with Escape. That keeps the words too, unless they were told that it cannot be. */
export const left = <Model extends Ending>(model: Model, message: Kept): Step<Model, EndCommand> =>
  model.told === undefined ? kept(model, message) : [model, [{ _tag: 'Issue', says: undefined }, letGo]]
