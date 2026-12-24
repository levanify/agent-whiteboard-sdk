import type { FontBook } from '../drawing/fonts/font-book.ts'
import { PlacedBoard } from '../layout/placed-board.ts'
import type { BoardReader } from '../model/frame.ts'
import { connectors } from './connectors.ts'
import { contrast } from './contrast.ts'
import { descriptions } from './descriptions.ts'
import type { Finding } from './finding.ts'
import { formulas } from './formulas.ts'
import { overlaps } from './overlaps.ts'
import { outside, stranded } from './placement.ts'
import { text } from './text.ts'

export type { Fault, Finding } from './finding.ts'

/** What a careful person would put right on this board. All fixes together make one batch. */
export function checkBoard(state: BoardReader, fonts: FontBook): readonly Finding[] {
  const view = new PlacedBoard(state)
  const faults = [...outside(view), ...overlaps(view), ...text(view, fonts), ...connectors(view, fonts)]
  return [...faults, ...contrast(view), ...stranded(view), ...formulas(view), ...descriptions(view)]
}
