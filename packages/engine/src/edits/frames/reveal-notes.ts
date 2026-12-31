import type { StoredEdit } from '../../kernel/changes/change.ts'
import { mustBe } from '../../kernel/define/must-be.ts'
import { graphChange } from '../../model/flow.ts'
import type { Theme } from '../../model/theme.ts'
import { restoreFlow } from '../undo/restore-flow.ts'
import { newNote } from './insert-notes.ts'

export interface WrittenNote {
  readonly id: string
  readonly words: string
  readonly x: number
  readonly y: number
  /** The ID of the person who wrote it. */
  readonly owner: string
}
/**
 * Puts notes of several people on the board as one change that can be undone, and each names who wrote it. A browser
 * may only sign for its own person, so there is no edit that people or agents can send for this.
 */
export const revealNotes = (notes: readonly WrittenNote[], theme?: Theme): StoredEdit => ({
  edit: restoreFlow.name,
  version: restoreFlow.version,
  recorded: mustBe(graphChange, {
    insert: true,
    frames: notes.map(({ id, words, x, y, owner }) => ({ ...newNote(id, words, x, y, theme), noteOwner: owner })),
    edges: [],
  }),
})
