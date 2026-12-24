import type { flows, heads } from '../../model/connector.ts'
import type { Notes } from '../notes.ts'

type Rule = readonly [name: string, value: string]
/** The properties of a style, as "fill:#f9f,stroke-width:4px". Commas in brackets belong to a colour. */
export function rulesOf(written: string): readonly Rule[] {
  const parts: string[] = []
  let depth = 0,
    start = 0
  for (const [at, letter] of [...written.split('').entries()]) {
    if (letter === '(') depth++
    else if (letter === ')') depth--
    else if ((letter === ',' && depth <= 0 && written[at - 1] !== '\\') || letter === ';') {
      parts.push(written.slice(start, at))
      start = at + 1
    }
  }
  return [...parts, written.slice(start)].flatMap((part): readonly Rule[] => {
    const at = part.indexOf(':')
    if (at < 0) return []
    const value = part
      .slice(at + 1)
      .replace('!important', '')
      .trim()
    return [[part.slice(0, at).trim().toLowerCase(), value]]
  })
}
/** The names of colours that people write by hand most often. */
const colours: Readonly<Record<string, string>> = {
  ...{ black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00' },
  ...{ orange: '#ffa500', purple: '#800080', pink: '#ffc0cb', brown: '#a52a2a', gray: '#808080', grey: '#808080' },
  ...{ lightgray: '#d3d3d3', lightgrey: '#d3d3d3', darkgray: '#a9a9a9', darkgrey: '#a9a9a9', silver: '#c0c0c0' },
  ...{ lightblue: '#add8e6', darkblue: '#00008b', navy: '#000080', skyblue: '#87ceeb', steelblue: '#4682b4' },
  ...{ lightgreen: '#90ee90', darkgreen: '#006400', lime: '#00ff00', limegreen: '#32cd32', teal: '#008080' },
  ...{ cyan: '#00ffff', aqua: '#00ffff', lightcyan: '#e0ffff', turquoise: '#40e0d0', olive: '#808000' },
  ...{ lightyellow: '#ffffe0', gold: '#ffd700', khaki: '#f0e68c', beige: '#f5f5dc', ivory: '#fffff0' },
  ...{ tomato: '#ff6347', coral: '#ff7f50', salmon: '#fa8072', lightcoral: '#f08080', darkred: '#8b0000' },
  ...{ crimson: '#dc143c', maroon: '#800000', darkorange: '#ff8c00', magenta: '#ff00ff', fuchsia: '#ff00ff' },
  ...{ violet: '#ee82ee', plum: '#dda0dd', lavender: '#e6e6fa', indigo: '#4b0082', lightpink: '#ffb6c1' },
  ...{ whitesmoke: '#f5f5f5', aliceblue: '#f0f8ff', wheat: '#f5deb3', tan: '#d2b48c', dodgerblue: '#1e90ff' },
}
function colourOf(value: string): string | undefined {
  const name = value.toLowerCase(),
    digits = /^#([\da-f]{3}|[\da-f]{6})(?:[\da-f]{2})?$/.exec(name)?.[1]
  if (digits !== undefined) return `#${digits.length === 3 ? digits.replace(/./g, '$&$&') : digits}`
  const parts = /^rgba?\(\s?(\d{1,3})\s?,\s?(\d{1,3})\s?,\s?(\d{1,3})\s?(?:,[^)]{0,20})?\)$/.exec(name)?.slice(1, 4)
  if (parts !== undefined)
    return `#${parts.map((part) => Math.min(255, Number(part)).toString(16).padStart(2, '0')).join('')}`
  return Object.hasOwn(colours, name) ? colours[name] : undefined
}
const lengthOf = (value: string, most: number): number | undefined => {
  const size = /^(\d{1,6}(?:\.\d{1,6})?)(px|pt|em|rem)?$/.exec(value),
    n = Number(size?.[1]) * (size?.[2] === 'pt' ? 4 / 3 : size?.[2]?.endsWith('em') ? 14 : 1)
  return size !== null && n <= most ? n : undefined
}
/** How a step looks. The board checks the values when it takes them in. */
export interface BoxLook {
  readonly fill?: string
  readonly colour?: string
  readonly borderColour?: string
  readonly borderWidth?: number
  readonly dash?: string
  readonly size?: number
  readonly bold?: boolean
  readonly italic?: boolean
  readonly underline?: boolean
  readonly align?: string
  readonly opacity?: number
  readonly flipX?: true
}
type Read<Look> = (value: string) => Look | undefined
const colour =
  <Name extends string>(name: Name) =>
  (value: string) => {
    const found = colourOf(value)
    return found === undefined ? undefined : ({ [name]: found } as { readonly [key in Name]: string })
  }
const dashed: Read<{ dash: 'dashed' | 'solid' }> = (value) => ({ dash: /[1-9]/.test(value) ? 'dashed' : 'solid' })
const isHeavy = (value: string) => /^(?:bold|bolder|[6-9]00)$/.test(value)

const box: Readonly<Record<string, Read<object>>> = {
  fill: (value) => (/^(?:none|transparent)$/.test(value) ? { fill: 'none' } : colour('fill')(value)),
  stroke: (value) => (/^(?:none|transparent)$/.test(value) ? { dash: 'none' } : colour('borderColour')(value)),
  'stroke-width': (value) => {
    const width = lengthOf(value, 100)
    return width === undefined ? undefined : width === 0 ? { dash: 'none' } : { borderWidth: width }
  },
  'stroke-dasharray': dashed,
  color: colour('colour'),
  'font-size': (value) => {
    const size = lengthOf(value, 1000)
    return size ? { size } : undefined
  },
  'font-weight': (value) => ({ bold: isHeavy(value) }),
  'font-style': (value) => ({ italic: value === 'italic' || value === 'oblique' }),
  'text-align': (value) => (/^(?:left|center|right)$/.test(value) ? { align: value } : undefined),
  'text-decoration': (value) => (value === 'underline' ? { underline: true } : undefined),
  opacity: (value) => (/^(?:0?\.\d{1,6}|[01])$/.test(value) ? { opacity: Number(value) } : undefined),
}
export interface LineLook {
  readonly colour?: string
  readonly width?: number
  readonly dash?: 'dashed' | 'dotted' | 'solid'
  readonly labelColour?: string
  readonly fromHead?: (typeof heads)[number]
  readonly toHead?: (typeof heads)[number]
  readonly flow?: (typeof flows)[number]
}
const line: Readonly<Record<string, Read<object>>> = {
  stroke: colour('colour'),
  'stroke-width': (value) => {
    const width = lengthOf(value, 32)
    return width ? { width } : undefined
  },
  'stroke-dasharray': dashed,
  color: colour('labelColour'),
  // The way of a line is no area here, and most styles turn it off just to be safe.
  fill: () => ({}),
}
function read(known: Readonly<Record<string, Read<object>>>, rules: readonly Rule[], notes: Notes): object {
  return Object.assign(
    {},
    ...rules.map(([name, value]) => {
      const found = Object.hasOwn(known, name) ? known[name]?.(value) : undefined
      if (!found) notes.add(`The style ${name.slice(0, 40)}:${value.slice(0, 40)}`)
      return found
    }),
  )
}
export const boxLook = (rules: readonly Rule[], notes: Notes): BoxLook => read(box, rules, notes)
export const lineLook = (rules: readonly Rule[], notes: Notes): LineLook => read(line, rules, notes)
