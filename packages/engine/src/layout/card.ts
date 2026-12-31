import type { Frame } from '../model/frame.ts'
import type { Tag } from '../model/tag.ts'
import { isDark } from './ink.ts'
import { dateText, type Mark } from './mark.ts'
import { fitted, widthOf, wrapped } from './measure.ts'
import { type Palette, paletteOf, pensOf } from './palette.ts'

type Content = Pick<Frame, 'tags' | 'style'> & {
  readonly label: string
  readonly width: number
  readonly card: NonNullable<Frame['card']>
}
export const cardWidth = 240
const inset = 12,
  tagRow = 26

/** Always one row, so that a tag more or less does not change the height of a card that has some. */
function chips(tags: readonly Tag[], y: number, width: number, look: Palette): readonly Mark[] {
  const { text } = pensOf(look),
    marks: Mark[] = []
  let x = inset
  for (const [index, { name: word, colour }] of tags.entries()) {
    const left = tags.length - index
    const says = fitted(word, width - inset - x - 16 - (left > 1 ? 30 : 0), 11),
      long = widthOf(says, 11) + 14
    if (x > inset && says !== word) {
      marks.push(text(x, y + 13, `+${left}`, { 'font-size': 11, fill: look.soft }))
      break
    }
    marks.push(
      { tag: 'rect', at: { x, y, width: long, height: 18, rx: 9, fill: colour } },
      text(x + 7, y + 13, says, { 'font-size': 11, fill: isDark(colour) ? '#ffffff' : '#192738' }),
    )
    x += long + 5
  }
  return marks
}

/** What a card shows, and how much height that takes. */
export function cardLayout({ label, width, card, tags, style }: Content): {
  readonly marks: readonly Mark[]
  readonly height: number
} {
  const { description = '', status, person, due } = card
  const look = paletteOf(style),
    { text } = pensOf(look),
    { soft, accent } = look
  const room = Math.max(24, width - 2 * inset),
    marks: Mark[] = []
  let y = inset
  if (tags !== undefined) {
    marks.push(...chips(tags, y, width, look))
    y += tagRow
  }
  for (const words of wrapped(label, room, 3, 14, true)) {
    marks.push(text(inset, y + 13, words, { 'font-size': 14, 'font-weight': 'bold' }))
    y += 18
  }
  if (description.trim() !== '') {
    y += 4
    for (const words of wrapped(description.trim(), room, 4)) {
      marks.push(text(inset, y + 12, words, { fill: soft }))
      y += 16
    }
  }
  if (status !== undefined) {
    y += 8
    marks.push(
      { tag: 'circle', at: { cx: inset + 4, cy: y + 7, r: 4, fill: accent } },
      text(inset + 14, y + 11, fitted(status, room - 14)),
    )
    y += 16
  }
  if (person !== undefined || due !== undefined) {
    y += 8
    const day = due === undefined ? '' : `Due ${dateText(due)}`,
      long = widthOf(day, 11)
    if (person !== undefined)
      marks.push(
        { tag: 'circle', at: { cx: inset + 9, cy: y + 9, r: 9, fill: '#44566c' } },
        text(inset + 9, y + 13, Array.from(person.trim())[0]?.toUpperCase() ?? '', {
          'font-size': 11,
          fill: '#ffffff',
          'text-anchor': 'middle',
        }),
        text(inset + 24, y + 13, fitted(person, room - 24 - (day === '' ? 0 : long + 8))),
      )
    if (day !== '') marks.push(text(width - inset, y + 13, day, { 'font-size': 11, fill: soft, 'text-anchor': 'end' }))
    y += 18
  }
  return { marks, height: y + inset }
}

/** The height of a card after a change. A card that somebody made taller stays that much taller. */
export function cardHeight(
  before: Pick<Frame, 'label' | 'width' | 'height' | 'card' | 'tags' | 'style'>,
  after: Content,
): number {
  const old = before.card === undefined ? before.height : cardLayout({ ...before, card: before.card }).height
  const natural = cardLayout(after).height
  return Math.max(natural, before.height + natural - old)
}
/** How much higher a card gets with its first tag, and lower without its last. */
export const roomForTags = ({ card, tags }: Pick<Frame, 'card' | 'tags'>): number =>
  card === undefined || tags === undefined ? 0 : tagRow
