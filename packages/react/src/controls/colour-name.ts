import { nameIn } from '../language/phrase.ts'

/** Where on the colour wheel each name ends, in degrees. */
const hues = [
  [15, 'red'],
  [40, 'orange'],
  [65, 'yellow'],
  [165, 'green'],
  [195, 'turquoise'],
  [250, 'blue'],
  [290, 'purple'],
  [345, 'pink'],
  [361, 'red'],
] as const

/** What to call a colour such as "#1f5eff" for somebody who does not see it. */
export const colourName = (colour: string): string => nameIn(englishName(colour))
export function englishName(colour: string): string {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16) / 255),
    most = Math.max(red, green, blue),
    least = Math.min(red, green, blue),
    spread = most - least,
    light = (most + least) / 2
  if (light > 0.98) return 'white'
  if (light < 0.06) return 'black'
  const depth = light > 0.75 ? 'light ' : light < 0.36 ? 'dark ' : ''
  // Pale and dull colours are greys to the eye.
  if (spread < 0.05 || (spread < 0.16 && light < 0.75)) return `${depth}grey`
  const turn =
      most === red ? (green - blue) / spread : most === green ? 2 + (blue - red) / spread : 4 + (red - green) / spread,
    hue = (turn * 60 + 360) % 360
  return depth + (hues.find(([end]) => hue < end)?.[1] ?? 'red')
}
