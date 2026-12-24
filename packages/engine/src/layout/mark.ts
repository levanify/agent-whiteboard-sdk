/** One SVG element, so the editor and the SVG export draw the same thing. */
export interface Mark {
  readonly tag: 'rect' | 'line' | 'circle' | 'polyline' | 'path' | 'text'
  readonly at: Readonly<Record<string, string | number>>
  readonly text?: string
  /** It stands beside the shape, on whatever is under that. */
  readonly isOutside?: true
  /** Where this part of a label leads. */
  readonly link?: string
}

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "2026-07-01" as "1 Jul 2026". */
export function dateText(day: string, withYear = true): string {
  const [year, month, date] = day.split('-').map(Number)
  return `${date} ${months[(month ?? 1) - 1]}${withYear ? ` ${year}` : ''}`
}
