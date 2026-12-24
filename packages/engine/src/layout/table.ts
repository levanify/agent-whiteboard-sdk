import { filterHeight, filterSays, seenTable } from '../model/filter.ts'
import { headingOf, type Matrix, usualLetters } from '../model/matrix.ts'
import { type Block, mergedBlocks } from '../model/merges.ts'
import type { Style } from '../model/style.ts'
import { cellLooks } from './cell-look.ts'
import type { Mark } from './mark.ts'
import { fitted, widthOf, wrapped } from './measure.ts'
import { pensOf } from './palette.ts'

const shown = (value: string | number | null | undefined): string =>
  value === null || value === undefined ? '' : String(value)
/** From one line of letters to the next. */
const rise = (size: number): number => (size * 4) / 3
/** How many lines of text there is room for in a table cell. */
export const cellLines = (height: number, size = usualLetters): number =>
  Math.max(1, Math.floor((height - 4) / rise(size)))
export const cellRoom = (width: number): number => width - 16
const anchors = { left: 'start', center: 'middle', right: 'end' } as const

export const faultColour = '#b42318'
/** The width of a line that somebody chose. Others are as thin as they come. */
export const chosenLine = 1.5
/** The parts of one line through a table that look the same, with a gap where there is none. */
function lineParts(places: readonly number[], lineAt: (index: number) => string | undefined) {
  const parts: { readonly from: number; to: number; readonly colour: string }[] = []
  for (const [index, from] of places.slice(0, -1).entries()) {
    const to = places[index + 1] ?? from,
      last = parts.at(-1),
      colour = lineAt(index)
    if (colour === undefined || colour === 'none') continue
    if (last?.to === from && last.colour === colour) last.to = to
    else parts.push({ from, to, colour })
  }
  return parts
}
/** A result with as many decimals as there is room for. The digits before the point are never left out. */
export function resultText(value: string | number | null, width: number, isBold = false, size = usualLetters): string {
  const whole = shown(value)
  if (typeof value !== 'number' || Number.isInteger(value) || Math.abs(value) < 0.001 || whole.includes('e'))
    return whole
  for (let places = 12; places >= 0; places--) {
    const short = String(Number(value.toFixed(places)))
    if (Number(short) !== 0 && widthOf(short, size, isBold) <= cellRoom(width)) return short
  }
  return whole
}
const sizeUp = (sizes: readonly number[]): number => sizes.reduce((sum, size) => sum + size, 0)
/** Where a merged cell lies, below the row of column names. */
export const blockSize = (
  { columns, rows }: Pick<Matrix, 'columns' | 'rows'>,
  { top, bottom, left, right }: Block,
) => ({
  width: sizeUp(columns.slice(left, right + 1).map((column) => column.width)),
  height: sizeUp(rows.slice(top, bottom + 1).map((row) => row.height)),
})

/** Stands where a filter is. */
const funnel = (x: number, y: number, fill: string): Mark => ({
  tag: 'path',
  at: {
    d: `M${x} ${y}L${x + 10} ${y}L${x + 6.2} ${y + 5}L${x + 6.2} ${y + 10}L${x + 3.8} ${y + 8.4}L${x + 3.8} ${y + 5}Z`,
    fill,
  },
})
/** What a table looks like, from its top left corner. */
export function tableMarks(whole: Matrix, style: Partial<Style> | undefined): readonly Mark[] {
  const { table: source, shown: table } = seenTable(whole),
    filter = filterSays(whole)
  const looks = cellLooks(source, style),
    { palette } = looks,
    { text, line } = pensOf(palette)
  const blocks = mergedBlocks(source)
  const { columns, rows, faults } = table,
    top = headingOf(table),
    across = columns.reduce((sum, column) => sum + column.width, 0)
  const marks: Mark[] =
    top === 0 ? [] : [{ tag: 'rect', at: { x: 0, y: 0, width: across, height: top, fill: palette.heading } }]
  let x = 0
  const starts = columns.map((column) => {
    const start = x
    const isFiltered = source.filter?.some((one) => one.column === column.id) === true
    if (top > 0)
      marks.push(
        text(start + 8, top / 2 + 4, fitted(column.label, cellRoom(column.width) - (isFiltered ? 14 : 0), 12, true), {
          'font-weight': 'bold',
        }),
      )
    if (top > 0 && isFiltered) marks.push(funnel(start + column.width - 18, top / 2 - 5, palette.accent))
    x += column.width
    return start
  })
  const texts: Mark[] = [],
    chosen: Mark[] = []
  const draw = (x1: number, y1: number, x2: number, y2: number, colour: string) => {
    const { tag, at } = line(x1, y1, x2, y2, colour)
    if (colour === palette.rule) marks.push({ tag, at })
    else chosen.push({ tag, at: { ...at, 'stroke-width': chosenLine, 'stroke-linecap': 'square' } })
  }
  const levels = [...starts, across],
    below = [top]
  let y = top
  const flat = (down: number) => {
    const lineAt = (index: number) =>
      blocks.some((one) => one.top < down && down <= one.bottom && one.left <= index && index <= one.right)
        ? undefined
        : looks.above(down, index)
    for (const { from, to, colour } of lineParts(levels, lineAt)) draw(from, y, to, y, colour)
  }
  for (const [down, row] of rows.entries()) {
    flat(down)
    for (const [index, value] of row.cells.entries()) {
      const block = blocks.find(
        (one) => one.top <= down && down <= one.bottom && one.left <= index && index <= one.right,
      )
      if (block !== undefined && (block.top !== down || block.left !== index)) continue
      const { width, height } =
          block === undefined ? { width: columns[index]?.width ?? 0, height: row.height } : blockSize(source, block),
        left = starts[index] ?? 0,
        own = looks.at(down, index),
        { size } = own,
        side = own.align ?? (typeof value === 'number' ? 'right' : 'left')
      if (own.fill !== undefined) marks.push({ tag: 'rect', at: { x: left, y, width, height, fill: own.fill } })
      const isResult = typeof source.rows[down]?.cells[index] === 'object',
        isFault = faults.size > 0 && faults.has(`${row.id}/${columns[index]?.id}`),
        words = isResult ? resultText(value, width, own.bold, size) : shown(value),
        lines = wrapped(words, cellRoom(width), cellLines(height, size), size, own.bold)
      const at = side === 'left' ? left + 8 : side === 'right' ? left + width - 8 : left + width / 2,
        high = rise(size),
        // The middle of the first line, and from there to the foot of its letters.
        middle = {
          top: 2 + high / 2,
          middle: height / 2 - ((lines.length - 1) * high) / 2,
          bottom: height - 2 - high / 2 - (lines.length - 1) * high,
        }[own.vertical]
      for (const [down, says] of lines.entries())
        texts.push(
          text(at, y + middle + size / 3 + down * high, says, {
            ...(side === 'left' ? {} : { 'text-anchor': anchors[side] }),
            ...(own.bold ? { 'font-weight': 'bold' } : {}),
            ...(own.italic ? { 'font-style': 'italic' } : {}),
            ...(own.underline ? { 'text-decoration': 'underline' } : {}),
            ...(size === usualLetters ? {} : { 'font-size': size }),
            ...(own.colour === palette.ink ? {} : { fill: own.colour }),
            ...(isFault ? { fill: faultColour } : {}),
          }),
        )
    }
    y += row.height
    below.push(y)
  }
  flat(rows.length)
  for (const [index, left] of levels.entries()) {
    const places = top > 0 ? [0, ...below] : below,
      lineAt = (part: number) => {
        const row = top > 0 ? part - 1 : part
        if (blocks.some((one) => one.left < index && index <= one.right && one.top <= row && row <= one.bottom))
          return undefined
        const colour = looks.before(row, index)
        // The edge of the frame is there already.
        return index === 0 && colour === palette.rule ? undefined : colour
      }
    for (const { from, to, colour } of lineParts(places, lineAt)) draw(left, from, left, to, colour)
  }
  if (filter !== undefined) {
    marks.push(
      funnel(8, y + 7, palette.accent),
      text(24, y + 16, fitted(filter, across - 32, 11), { 'font-size': 11, fill: palette.soft }),
      line(0, y + filterHeight, across, y + filterHeight),
    )
  }
  return [...marks, ...chosen, ...texts]
}
