import { shiftCells } from '@agent-whiteboard/engine'
import { type Cell, copiedCells, pastedCells } from './cells.ts'

/** Cells as somebody would type them, with their place, so that formulas can be written for another one. */
export interface CopiedCells {
  readonly typed: readonly (readonly Cell[])[]
  /** What a reader sees. Other programs get this. */
  readonly shown: readonly (readonly Cell[])[]
  /** The place of the first cell in its table, from 0. The row of column names is -1. */
  readonly row: number
  readonly column: number
  /** Merged cells by their places in this block. */
  readonly merges: readonly Merge[]
  /** Cells that are cut keep naming the same ones when they are pasted. */
  readonly isCut: boolean
}
interface Merge {
  readonly top: number
  readonly bottom: number
  readonly left: number
  readonly right: number
}
export interface CellsPasted {
  readonly cells: readonly (readonly Cell[])[]
  readonly merges: readonly Merge[]
  readonly from: { readonly row: number; readonly column: number } | undefined
}
const mark = 'data-agent-whiteboard-cells'
const escaped = (text: string): string =>
  text.replace(/[&<>"]/g, (sign) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[sign] ?? sign)

export function packedCells({ typed, shown, row, column, merges, isCut }: CopiedCells) {
  const held = encodeURIComponent(JSON.stringify({ typed, row, column, merges, isCut }))
  const lines = shown.map((cells, down) => {
    const parts = cells.flatMap((cell, across) => {
      const merge = merges.find(
        ({ top, bottom, left, right }) => top <= down && down <= bottom && left <= across && across <= right,
      )
      if (merge !== undefined && (merge.top !== down || merge.left !== across)) return []
      const span =
        merge === undefined
          ? ''
          : ` colspan="${merge.right - merge.left + 1}" rowspan="${merge.bottom - merge.top + 1}"`
      return [`<td${span}>${escaped(String(cell ?? '')).replaceAll('\n', '<br>')}</td>`]
    })
    return `<tr>${parts.join('')}</tr>`
  })
  return { html: `<table ${mark}="${held}"><tbody>${lines.join('')}</tbody></table>`, text: copiedCells(shown) }
}

const isPlace = (value: unknown): value is number =>
  Number.isInteger(value) && Number(value) >= -1 && Number(value) < 300
const isCell = (value: unknown): value is Cell =>
  value === null || typeof value === 'number' || (typeof value === 'string' && value.length <= 2100)
/** Anybody can put anything on the clipboard, so what does not look like cells is left alone. */
function held(html: string) {
  const found = html.length > 40_000_000 ? undefined : new RegExp(`${mark}="([^"]*)"`).exec(html)?.[1]
  if (found === undefined) return undefined
  try {
    const { typed, row, column, merges, isCut } = JSON.parse(decodeURIComponent(found)) as Record<string, unknown>
    if (!Array.isArray(typed) || !typed.every((line) => Array.isArray(line) && line.every(isCell))) return undefined
    if (!isPlace(row) || !isPlace(column) || !Array.isArray(merges)) return undefined
    const blocks = merges.filter(
      (one: Partial<Merge> | null): one is Merge =>
        one !== null && [one.top, one.bottom, one.left, one.right].every(isPlace),
    )
    return { typed: typed as readonly (readonly Cell[])[], row, column, merges: blocks, isCut: isCut === true }
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof URIError || error instanceof TypeError) return undefined
    throw error
  }
}
/** What is pasted, with formulas if it was copied from a table here. */
export function unpackedCells({ html, text }: { readonly html: string; readonly text: string }): CellsPasted {
  const ours = held(html)
  if (ours === undefined) return { cells: pastedCells(text), merges: [], from: undefined }
  const { typed, row, column, merges, isCut } = ours
  return { cells: typed, merges, from: isCut ? undefined : { row, column } }
}
/** A cell that is copied some places further. Its formula names cells as many places further. */
export const shifted = (cell: Cell | undefined, right: number, down: number): Cell =>
  typeof cell === 'string' && cell.startsWith('=') ? shiftCells(cell, right, down) : (cell ?? null)
