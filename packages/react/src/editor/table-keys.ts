import { isCovered } from '@agent-whiteboard/engine'
import type { KeyboardEvent } from 'react'
import type { Table } from './table-range.ts'

type Key = Pick<KeyboardEvent, 'key' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'>
export type TableKey =
  /** Keeps what was written and goes one down. */
  | { readonly does: 'keep' | 'write' | 'stop' | 'leave' | 'undo' | 'redo' | 'tools' | 'all' | 'clear' }
  | { readonly does: 'tab'; readonly by: 1 | -1 }
  | { readonly does: 'look'; readonly what: 'bold' | 'italic' | 'underline' }
  | { readonly does: 'go'; readonly down: number; readonly right: number }
const looks: Readonly<Partial<Record<string, 'bold' | 'italic' | 'underline'>>> = {
  ...{ b: 'bold', i: 'italic', u: 'underline' },
}
const ways: Readonly<Partial<Record<string, readonly [down: number, right: number]>>> = {
  ...{ ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] },
}
/** What a key does in the cells. Without anything it writes. */
export function tableKey({ key, shiftKey, altKey, ctrlKey, metaKey }: Key, isWriting: boolean): TableKey | undefined {
  // Enter with one of these starts a line in the cell.
  if (key === 'Enter' && !(isWriting && (shiftKey || altKey))) return { does: isWriting ? 'keep' : 'write' }
  if (key === 'Tab') return { does: 'tab', by: shiftKey ? -1 : 1 }
  if (key === 'Escape') return { does: isWriting ? 'stop' : 'leave' }
  if (isWriting) return undefined
  const letter = ctrlKey || metaKey ? key.toLowerCase() : '',
    what = looks[letter],
    way = ways[key]
  if (letter === 'z') return { does: shiftKey ? 'redo' : 'undo' }
  if (letter === 'y') return { does: 'redo' }
  if (what !== undefined) return { does: 'look', what }
  if (altKey && key === 'F10') return { does: 'tools' }
  if (letter === 'a') return { does: 'all' }
  if (key === 'F2') return { does: 'write' }
  if (key === 'Delete' || key === 'Backspace') return { does: 'clear' }
  return way === undefined ? undefined : { does: 'go', down: way[0], right: way[1] }
}
/** The next cell that shows, counted through the rows. It is past either end if there is none. */
export function cellAfter(
  table: Table,
  { at, by, above, rows }: { readonly at: number; readonly by: 1 | -1; readonly above: number; readonly rows: number },
): number {
  const wide = table.columns.length
  let next = at + by
  while (next >= above * wide && next < rows * wide && isCovered(table, Math.floor(next / wide) - above, next % wide))
    next += by
  return next
}
