import type { PlacedBoard } from '../layout/placed-board.ts'
import { functionNames } from '../model/formula/functions.ts'
import { shownTable } from '../model/formula/results.ts'
import type { Frame } from '../model/frame.ts'
import type { Matrix } from '../model/matrix.ts'
import type { Finding } from './finding.ts'

/** What helps to write a formula that works. */
export const formulaHint = `A formula names cells by letter and number, such as B1 or B1:B3, and not by their IDs or the names of columns. It knows only ${functionNames.join(', ')}`
/** The formulas of a table that have no result, by row and column, and why. */
function faultsOf(matrix: Matrix | undefined): readonly (readonly [cell: string, says: string])[] {
  // A fault that comes from another cell is put right there.
  return matrix === undefined ? [] : [...shownTable(matrix).faults].filter(([, says]) => !says.startsWith('Fault in '))
}
export const withoutResult = (frames: Iterable<Pick<Frame, 'id' | 'matrix'>>): readonly string[] =>
  [...frames].flatMap(({ id, matrix }) => faultsOf(matrix).map(([cell, says]) => `${cell} in ${id}: ${says}`))

/** Formulas that have no result. */
export const formulas = (view: PlacedBoard): Finding[] =>
  view.frames.flatMap(({ id, label, matrix }): Finding[] => {
    const faults = faultsOf(matrix)
    if (faults.length === 0) return []
    const some = faults.slice(0, 5).map(([cell, says]) => `${cell} says "${says}"`)
    return [
      {
        fault: 'formula',
        ids: [id],
        says: `Formulas in the table ${view.name({ id, label })} have no result: ${some.join(', ')}${faults.length > 5 ? ` and ${faults.length - 5} more` : ''}. Write them anew with setBoardCell. ${formulaHint}`,
      },
    ]
  })
