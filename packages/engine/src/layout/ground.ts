import { type Background, patternColour, patternStep } from '../model/background.ts'
import { type Element, element } from '../xml/element.ts'
import type { Box } from './presentation.ts'

/** So many lines at most. On a very large picture there is more room between them, as on a screen far away. */
const mostLines = 2000
/** The board itself under this part of it. */
export function groundPaint({ colour, pattern }: Background, { x, y, width, height }: Box): readonly Element[] {
  const paint = colour === undefined ? [] : [element('rect', { width, height, fill: colour })]
  if (pattern === undefined || pattern === 'plain') return paint
  let step = patternStep
  while ((width + height) / step > mostLines) step *= 2
  const from = (start: number, length: number): readonly number[] => {
    const first = Math.ceil(start / step) * step - start
    return Array.from({ length: Math.max(0, Math.floor((length - first) / step) + 1) }, (_, i) => first + i * step)
  }
  const down = from(y, height),
    across = from(x, width),
    isDots = pattern === 'dots'
  const d = [
    ...down.map((at) => `M${isDots ? (across[0] ?? 0) : 0} ${at}H${width}`),
    ...(pattern === 'squares' ? across.map((at) => `M${at} 0V${height}`) : []),
  ].join('')
  // A dot is a dash of no length with round ends.
  const look = isDots
    ? { 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-dasharray': `0 ${step}` }
    : { 'stroke-width': 1 }
  return d === '' ? paint : [...paint, element('path', { d, fill: 'none', stroke: patternColour(colour), ...look })]
}
