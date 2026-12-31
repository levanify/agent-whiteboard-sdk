import { attribute, type Element, elementsOf, localName, numberAt } from '../../xml/element.ts'

export interface Colour {
  readonly hex: string
  /** From 0, which cannot be seen, to 1. */
  readonly solidity: number
}
export interface Palette {
  /** The colours of the theme by their name there, such as accent1. */
  readonly theme: ReadonlyMap<string, string>
  /** Which of them a slide means by names such as bg1. */
  readonly means: Readonly<Record<string, string>> & { readonly tx1?: string }
}
type Triple = readonly [number, number, number]
const named: Readonly<Record<string, string>> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  green: '#008000',
  blue: '#0000ff',
  yellow: '#ffff00',
  cyan: '#00ffff',
  magenta: '#ff00ff',
  gray: '#808080',
  grey: '#808080',
  ltGray: '#d3d3d3',
  lightGray: '#d3d3d3',
  dkGray: '#a9a9a9',
  darkGray: '#a9a9a9',
  orange: '#ffa500',
  purple: '#800080',
  navy: '#000080',
  teal: '#008080',
  maroon: '#800000',
  olive: '#808000',
  lime: '#00ff00',
  silver: '#c0c0c0',
  darkBlue: '#00008b',
  darkRed: '#8b0000',
  darkGreen: '#006400',
  lightBlue: '#add8e6',
  lightGreen: '#90ee90',
  lightYellow: '#ffffe0',
}
const colourNames = new Set(['srgbClr', 'schemeClr', 'sysClr', 'prstClr', 'scrgbClr', 'hslClr'])

const within = (n: number, most = 1): number => Math.min(most, Math.max(0, n))
export const hexOf = (rgb: Triple): string =>
  `#${rgb
    .map((part) =>
      Math.round(within(part) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
function rgbOf(hex: string): Triple {
  const part = (at: number): number => Number.parseInt(hex.slice(at, at + 2), 16) / 255
  return [part(1), part(3), part(5)]
}
function toHsl([r, g, b]: Triple): Triple {
  const most = Math.max(r, g, b),
    least = Math.min(r, g, b),
    light = (most + least) / 2,
    range = most - least
  if (range === 0) return [0, 0, light]
  const turn = most === r ? ((g - b) / range + 6) % 6 : most === g ? (b - r) / range + 2 : (r - g) / range + 4
  return [turn / 6, range / (1 - Math.abs(2 * light - 1)), light]
}
function fromHsl([hue, strong, light]: Triple): Triple {
  const reach = strong * Math.min(light, 1 - light)
  const part = (n: number): number => {
    const k = (n + hue * 12) % 12
    return light - reach * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  }
  return [part(0), part(8), part(4)]
}
const linear = (part: number): number => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4)
const curved = (part: number): number => (part <= 0.0031308 ? part * 12.92 : 1.055 * part ** (1 / 2.4) - 0.055)
const each = (rgb: Triple, change: (part: number) => number): Triple => [
  within(change(rgb[0])),
  within(change(rgb[1])),
  within(change(rgb[2])),
]
/** One colour laid over another, as if it were see-through. */
export const mixed = (over: string, under: string, solidity: number): string => {
  const below = rgbOf(under),
    [r, g, b] = rgbOf(over)
  const part = (a: number, at: 0 | 1 | 2) => a * solidity + below[at] * (1 - solidity)
  return hexOf([part(r, 0), part(g, 1), part(b, 2)])
}

function plainOf(one: Element, { theme, means }: Palette, own: string | undefined): string | undefined {
  const said = attribute(one, 'val') ?? ''
  switch (localName(one.name)) {
    case 'srgbClr':
      return /^[0-9a-f]{6}$/i.test(said) ? `#${said.toLowerCase()}` : undefined
    case 'schemeClr':
      return said === 'phClr' ? own : theme.get(means[said] ?? said)
    case 'sysClr':
      return `#${(/^[0-9a-f]{6}$/i.exec(attribute(one, 'lastClr') ?? '')?.[0] ?? (said === 'window' ? 'ffffff' : '000000')).toLowerCase()}`
    case 'prstClr':
      return named[said] ?? '#808080'
    case 'scrgbClr': {
      const part = (name: string) => curved((numberAt(one, name) ?? 0) / 100_000)
      return hexOf([part('r'), part('g'), part('b')])
    }
    default: {
      const part = (name: string, whole: number) => (numberAt(one, name) ?? 0) / whole
      return hexOf(
        fromHsl([within(part('hue', 21_600_000)), within(part('sat', 100_000)), within(part('lum', 100_000))]),
      )
    }
  }
}
/** The colour that is in an element, such as in solidFill. `own` is the one a shape gives to the style of its theme. */
export function colourIn(holder: Element | undefined, palette: Palette, own?: string): Colour | undefined {
  const one = holder && elementsOf(holder).find(({ name }) => colourNames.has(localName(name))),
    hex = one && plainOf(one, palette, own)
  if (one === undefined || hex === undefined) return undefined
  let rgb = rgbOf(hex),
    solidity = 1
  for (const step of elementsOf(one)) {
    const by = (numberAt(step, 'val') ?? 0) / 100_000
    const inHsl = (change: (hsl: Triple) => Triple) => {
      rgb = each(fromHsl(change(toHsl(rgb))), (part) => part)
    }
    switch (localName(step.name)) {
      case 'alpha':
        solidity = within(by)
        break
      case 'lumMod':
        inHsl(([h, s, l]) => [h, s, within(l * by)])
        break
      case 'lumOff':
        inHsl(([h, s, l]) => [h, s, within(l + by)])
        break
      case 'satMod':
        inHsl(([h, s, l]) => [h, within(s * by), l])
        break
      case 'shade':
        rgb = each(rgb, (part) => curved(linear(part) * by))
        break
      case 'tint':
        rgb = each(rgb, (part) => curved(linear(part) * by + 1 - by))
        break
    }
  }
  return { hex: hexOf(rgb), solidity }
}

const same = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'] as const
export const usualMeans = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' } as const
export function themeColours(theme: Element | undefined): ReadonlyMap<string, string> {
  const nothing: Palette = { theme: new Map(), means: {} },
    scheme = theme && [...elementsOf(theme)].flatMap(elementsOf).find(({ name }) => name === 'a:clrScheme'),
    colours = new Map<string, string>()
  for (const one of scheme === undefined ? [] : elementsOf(scheme)) {
    const colour = colourIn(one, nothing)
    if (colour !== undefined) colours.set(localName(one.name), colour.hex)
  }
  for (const [index, name] of same.entries())
    if (!colours.has(name))
      colours.set(name, index === 0 || index === 2 ? '#000000' : index < 4 ? '#ffffff' : '#4472c4')
  return colours
}
