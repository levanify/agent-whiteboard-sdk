import { plain } from '../layout/label.ts'
import { linkWords } from '../layout/media.ts'
import { lookOf } from '../layout/routes.ts'
import type { Connector } from '../model/connector.ts'
import type { Artwork, Picture } from '../model/media.ts'
import { shapeKinds } from '../model/shape.ts'
import { borderOf, type Style } from '../model/style.ts'

export const isSame = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
export function quoted(text: string): string {
  const line = text.trim().split(/\s*\n\s*/)[0] ?? ''
  return `“${line.length > 40 ? `${line.slice(0, 39)}…` : line}”`
}

const hues = [
  [12, 'red'],
  [42, 'orange'],
  [68, 'yellow'],
  [160, 'green'],
  [190, 'teal'],
  [255, 'blue'],
  [290, 'purple'],
  [340, 'pink'],
  [360, 'red'],
] as const
/** What somebody would call a hex colour. */
export function colourName(hex: string): string {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255)
  const most = Math.max(red, green, blue),
    spread = most - Math.min(red, green, blue),
    light = most - spread / 2
  if (light > 0.97) return 'white'
  if (light < 0.08) return 'black'
  const strength = spread / (1 - Math.abs(2 * light - 1)),
    shade = light > 0.8 ? 'light ' : light < 0.3 ? 'dark ' : ''
  if (strength < 0.12) return `${shade}grey`
  const sector =
    most === red ? (green - blue) / spread : most === green ? 2 + (blue - red) / spread : 4 + (red - green) / spread
  const hue = (sector * 60 + 360) % 360
  return `${shade}${hues.find(([to]) => hue <= to)?.[1] ?? 'red'}`
}
const toColour = (before: string, after: string): string => {
  const name = colourName(after)
  return colourName(before) === name ? `another ${name}` : name
}
const compared = (before: number, after: number, more: string, less: string): string => (after > before ? more : less)

/** Each thing that is different, by a word for it and in a sentence. */
type Said = readonly [about: string, says: string]
const mostSaid = 2
/** A few differences are said one by one. Many of them are only named. */
const summed = (all: readonly Said[], name: string): readonly string[] =>
  all.length <= mostSaid
    ? all.map(([, says]) => says)
    : [`Changed the look of ${name}: ${all.map(([about]) => about).join(', ')}`]

const sideways = { left: 'to the left', center: 'in the middle', right: 'to the right' } as const,
  upright = { top: 'at the top', middle: 'halfway down', bottom: 'at the bottom' } as const
export function styleSays(from: Style | undefined, to: Style | undefined, name: string): readonly string[] {
  const before = from ?? plain,
    after = to ?? plain,
    all: Said[] = []
  const differs = (key: keyof Style) => !isSame(before[key], after[key])
  if (differs('preset')) {
    const shape = shapeKinds[after.preset].says.toLowerCase()
    all.push(['shape', `Made ${name} ${/^[aeio]/.test(shape) ? 'an' : 'a'} ${shape} shape`])
  } else if (differs('outline'))
    all.push([
      'outline',
      `${after.outline === undefined ? 'Took its own outline from' : 'Gave'} ${name}${after.outline === undefined ? '' : ' another outline'}`,
    ])
  if (differs('fill'))
    all.push([
      'colour',
      after.fill === 'none'
        ? `Took the colour out of ${name}`
        : `Coloured ${name} ${before.fill === 'none' ? colourName(after.fill) : toColour(before.fill, after.fill)}`,
    ])
  const old = borderOf(before),
    now = borderOf(after)
  // A shape brings its own border along, which is no change of its own.
  if (!isSame(old, now) && (['borderColour', 'borderWidth', 'dash'] as const).some(differs)) {
    const how =
      old === undefined || now === undefined
        ? ''
        : [
            old.colour === now.colour ? '' : toColour(old.colour, now.colour),
            old.width === now.width ? '' : compared(old.width, now.width, 'thicker', 'thinner'),
            old.dash === now.dash ? '' : now.dash,
          ]
            .filter(Boolean)
            .join(' and ')
    all.push([
      'border',
      now === undefined
        ? `Took the border from ${name}`
        : old === undefined
          ? `Gave ${name} a border`
          : `Made the border of ${name} ${how}`,
    ])
  }
  if (differs('accent'))
    all.push([
      'main colour',
      `Gave ${name} ${after.accent === undefined ? 'its usual colours inside' : `${colourName(after.accent)} as its main colour`}`,
    ])
  if (differs('opacity'))
    all.push([
      'see-through',
      `Made ${name} ${compared(before.opacity ?? 1, after.opacity ?? 1, 'less', 'more')} see-through`,
    ])
  if (differs('flipX') || differs('flipY')) all.push(['side', `Flipped ${name}`])
  if (differs('degrees')) all.push(['turn', `Turned ${name}`])
  if (differs('colour')) all.push(['text colour', `Made the text of ${name} ${toColour(before.colour, after.colour)}`])
  if (differs('size'))
    all.push(['text size', `Made the text of ${name} ${compared(before.size, after.size, 'larger', 'smaller')}`])
  if (differs('font')) all.push(['font', `Set the text of ${name} in ${after.font ?? 'Arial'}`])
  for (const [key, word] of [
    ['bold', 'bold'],
    ['italic', 'italic'],
    ['underline', 'underlined'],
    ['strike', 'struck through'],
  ] as const)
    if ((before[key] ?? false) !== (after[key] ?? false))
      all.push([word, `Made the text of ${name} ${after[key] ? '' : 'no longer '}${word}`])
  if (differs('align')) all.push(['text place', `Put the text of ${name} ${sideways[after.align ?? 'center']}`])
  if (differs('verticalAlign'))
    all.push(['text place', `Put the text of ${name} ${upright[after.verticalAlign ?? 'middle']}`])
  if (differs('list'))
    all.push([
      'list',
      after.list === undefined
        ? `Made the text of ${name} no longer a list`
        : `Made the text of ${name} a list with ${after.list}`,
    ])
  return summed(all, name)
}

const pictureLooks = ['crop', 'corner', 'border', 'alt'] as const
function pictureSays(before: Picture, after: Picture, name: string): readonly string[] {
  const all: Said[] = []
  if (before.data !== after.data) all.push(['the picture itself', `Put another picture in the place of ${name}`])
  const words = {
    crop: ['Cropped', 'Showed all again of'],
    corner: ['Rounded the corners of', 'Made the corners square of'],
    border: ['Changed the border of', 'Took the border from'],
    alt: ['Described what is on', 'Took the description from'],
  } as const
  for (const key of pictureLooks)
    if (!isSame(before[key], after[key]) && !(key === 'crop' && before.data !== after.data))
      all.push([
        { crop: 'crop', corner: 'corners', border: 'border', alt: 'description' }[key],
        `${words[key][after[key] === undefined ? 1 : 0]} ${name}`,
      ])
  return summed(all, name)
}
export function artworkSays(before: Artwork | undefined, after: Artwork | undefined, name: string): readonly string[] {
  if (before?.kind === 'picture' && after?.kind === 'picture') return pictureSays(before, after, name)
  if (after?.kind === 'link') return [`Pointed ${name} to ${linkWords(after.address).whole}`]
  if (before?.kind === 'ink' && after?.kind === 'ink') {
    if (!isSame(before.samples, after.samples)) return [`Drew ${name} differently`]
    if (before.colour !== after.colour) return [`Made ${name} ${toColour(before.colour, after.colour)}`]
    if (before.width !== after.width)
      return [`Made ${name} ${compared(before.width, after.width, 'thicker', 'thinner')}`]
  }
  return [`Changed ${name}`]
}
/** Addresses of mail have no host, so they are shown as they are. */
export const linkSays = (after: string | undefined, name: string): string =>
  after === undefined
    ? `Took the link from ${name}`
    : `Linked ${name} to ${/^https?:/i.test(after) ? linkWords(after).whole : after.replace(/^mailto:/i, '')}`

const headNames = {
  none: 'no head',
  arrow: 'an arrow',
  triangle: 'an arrowhead',
  triangleOpen: 'an open arrowhead',
  circle: 'a dot',
  circleOpen: 'a circle',
  diamond: 'a diamond',
  diamondOpen: 'an open diamond',
  bar: 'a bar',
  bars: 'two bars',
  cross: 'a cross',
  one: 'the sign for one',
  many: 'a crow’s foot, for many',
  zeroOrOne: 'the signs for zero or one',
  oneOrMany: 'the signs for one or many',
  zeroOrMany: 'the signs for zero or many',
} as const
export function lineSays(from: Connector, to: Connector, name: string): readonly string[] {
  const before = lookOf(from),
    after = lookOf(to),
    all: Said[] = []
  if (before.line !== after.line)
    all.push([
      'route',
      `Made ${name} ${{ elbow: 'go round corners', straight: 'straight', curved: 'curved' }[after.line]}`,
    ])
  if (!isSame(from.via, to.via))
    all.push(['bends', to.via === undefined ? `Took the bends out of ${name}` : `Bent ${name}`])
  if (before.colour !== after.colour) all.push(['colour', `Made ${name} ${toColour(before.colour, after.colour)}`])
  if (before.width !== after.width)
    all.push(['width', `Made ${name} ${compared(before.width, after.width, 'thicker', 'thinner')}`])
  if (before.dash !== after.dash)
    all.push(['dashes', `Made ${name} ${after.dash === 'dashDot' ? 'dashed and dotted' : after.dash}`])
  if (before.opacity !== after.opacity)
    all.push(['see-through', `Made ${name} ${compared(before.opacity, after.opacity, 'less', 'more')} see-through`])
  if (from.flow !== to.flow)
    all.push([
      'dots',
      to.flow === undefined ? `Took the moving dots off ${name}` : `Let ${to.flow} dots move along ${name}`,
    ])
  if (before.fromHead !== after.fromHead) all.push(['start', `Made ${name} start with ${headNames[after.fromHead]}`])
  if (before.toHead !== after.toHead) all.push(['end', `Made ${name} end with ${headNames[after.toHead]}`])
  if (from.labelAt !== to.labelAt) all.push(['label place', `Moved the label of ${name}`])
  if (before.labelSize !== after.labelSize)
    all.push([
      'label size',
      `Made the label of ${name} ${compared(before.labelSize, after.labelSize, 'larger', 'smaller')}`,
    ])
  if (before.labelFill !== after.labelFill)
    all.push([
      'label background',
      after.labelFill === undefined || after.labelFill === 'none'
        ? `Put ${after.labelFill === undefined ? 'the colour of the board' : 'nothing'} behind the label of ${name}`
        : `Put ${colourName(after.labelFill)} behind the label of ${name}`,
    ])
  if (from.labelColour !== to.labelColour)
    all.push(['label colour', `Made the label of ${name} ${toColour(before.labelColour, after.labelColour)}`])
  return summed(all, name)
}
