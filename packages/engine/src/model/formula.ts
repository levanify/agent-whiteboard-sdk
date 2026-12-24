import { lastingText } from '../kernel/define/ids.ts'

export const longestFormula = 2000
/** LaTeX, as somebody wrote it. */
export const formula = lastingText('Formula', longestFormula, /\S/)
/** What starts and ends a formula in other programs is not a part of it. */
export function bareFormula(written: string): string {
  const said = written.trim()
  for (const [start, end] of [
    ['$$', '$$'],
    ['$', '$'],
    ['\\[', '\\]'],
    ['\\(', '\\)'],
  ] as const)
    if (said.length > start.length + end.length && said.startsWith(start) && said.endsWith(end))
      return said.slice(start.length, -end.length).trim()
  return said
}
/** What a new formula looks like. */
export const formulaLook = {
  preset: 'rect',
  fill: 'none',
  colour: '#192738',
  size: 24,
  bold: false,
  italic: false,
  dash: 'none',
} as const
