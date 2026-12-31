import type { Updates } from '../controls/model.ts'
import { phrase } from '../language/phrase.ts'
import type { Box, Chosen } from './chosen.ts'
import { type Cells, type Change, type Command, type Model, refusing } from './editor-model.ts'
import { lookToWrite } from './writing-room.ts'

/** What is chosen on the board. */
export interface ChoiceMessages {
  /** `was` is what was chosen and is still on the board. */
  readonly Chose: { readonly next: Chosen; readonly was: Chosen }
  /** `box` is the first of the cells on the board, when somebody goes into a table. */
  readonly CellsPicked: { readonly cells: Cells | undefined; readonly box?: Box | undefined }
  /** From now on each press adds to the choice, or no longer. */
  readonly AddsTurned: { readonly adds: boolean }
}
export function choosing(model: Model, next: Chosen, was: Chosen): Change {
  const { cells } = model
  const changed: Model = {
    ...refusing(model, undefined),
    chosen: next,
    remark: undefined,
    cells: cells !== undefined && next.has(cells.table) ? cells : undefined,
    adds: next.size > 0 && model.adds,
  }
  if (next.symmetricDifference(was).size === 0) return [changed, []]
  const says = phrase('{size} chosen', { size: next.size })
  return [
    changed,
    [
      ...(next.size > 1 ? [{ _tag: 'Say' as const, words: says, topic: 'chosen' }] : []),
      { _tag: 'TellChosen', ids: next },
    ],
  ]
}

export const choiceUpdates: Updates<Model, Command, ChoiceMessages> = {
  Chose: (model, { next, was }) => choosing(model, next, was),
  CellsPicked: (model, { cells, box }) => {
    const { touches, size, sight } = model,
      isTiny = sight.zoom < 16 / 12
    return [
      {
        ...model,
        cells,
        sight: box !== undefined && touches && isTiny ? lookToWrite(box, 12, size, sight.zoom) : sight,
      },
      [],
    ]
  },
  AddsTurned: (model, { adds }) => [{ ...model, adds }, []],
}
