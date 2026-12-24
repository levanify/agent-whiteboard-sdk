import { functionNames, triedFormula } from '@agent-whiteboard/engine'
import type { CSSProperties, ReactNode } from 'react'
import { phrase } from '../language/phrase.ts'
import type { Table } from './table-range.ts'

/** Whether the name of a cell can come next: after "=", a bracket, a comma or a sign. */
export const isNaming = (before: string): boolean => before.startsWith('=') && /[-=+*/^&<>(,;:]\s*$/.test(before)
/** The functions that begin like the word at the end. */
export function functionsLike(text: string): readonly string[] {
  const [begun = ''] = /[A-Za-z]+$/.exec(text) ?? []
  return begun === '' ? [] : functionNames.filter((name) => name.startsWith(begun.toUpperCase()))
}

/** What a formula gives, while it is written. */
export function FormulaHint({
  table,
  at,
  text,
  place,
}: {
  readonly table: Table
  readonly at: { readonly row: string; readonly column: string }
  readonly text: string
  readonly place: Required<Pick<CSSProperties, 'left' | 'top' | 'height'>> & {
    readonly [side in 'left' | 'top' | 'height']: number
  }
}): ReactNode {
  const tried = triedFormula(table, at, text),
    likely = functionsLike(text)
  const says =
    likely.length > 0
      ? likely.map((name) => `${name}( )`).join('  ')
      : tried === undefined || isNaming(text)
        ? phrase('Press a cell to use it, or write its name, such as B2 or SUM(B1:B4)')
        : 'fault' in tried
          ? tried.fault
          : `= ${tried.value ?? 'empty'}`
  return (
    <p className="ao-formula-hint" style={{ left: place.left, top: place.top + place.height + 6 }}>
      {says}
    </p>
  )
}
