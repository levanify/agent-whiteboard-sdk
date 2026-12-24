import type { FontBook } from '../drawing/fonts/font-book.ts'
import type { FontKey } from '../drawing/model/drawing.ts'
import { reactions as order } from '../kernel/messages/presence.ts'
import { extraSize } from '../model/face.ts'
import type { Frame } from '../model/frame.ts'
import { isDark } from './ink.ts'
import type { Mark } from './mark.ts'

interface Box {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}
type Marked = Pick<Frame, 'style' | 'tags' | 'reactions'> & { readonly width: number; readonly height: number }
export const emojiFont = 'Arial, Apple Color Emoji, Segoe UI Emoji, Noto Color Emoji, sans-serif'
const arial: FontKey = { family: 'Arial', bold: false, italic: false }

const widthOf = (text: string, size: number, fonts: FontBook): number =>
  fonts.shape(text, arial).reduce((all, { glyphs }) => glyphs.reduce((sum, { advance }) => sum + advance, all), 0) *
  size
function fitted(text: string, width: number, size: number, fonts: FontBook): string {
  if (widthOf(text, size, fonts) <= width) return text
  const letters = Array.from(text)
  while (letters.length > 1 && widthOf(`${letters.join('')}\u2026`, size, fonts) > width) letters.pop()
  return `${letters.join('').trimEnd()}\u2026`
}

export interface Pill extends Box {
  readonly emoji: string
  readonly by: readonly { readonly by: string; readonly byName: string }[]
}
/** The reactions on a frame, one pill for each emoji, on the lower edge from the right. */
export function reactionPills(item: Marked, fonts: FontBook): readonly Pill[] {
  const { reactions = [], width, height } = item,
    size = extraSize(item),
    known: readonly string[] = order
  const place = (emoji: string): number => (known.includes(emoji) ? known.indexOf(emoji) : known.length)
  const kinds = [...new Set(reactions.map(({ emoji }) => emoji))].sort((a, b) => place(a) - place(b))
  let right = width - size * 0.4,
    row = 0
  return kinds.reverse().map((emoji) => {
    const by = reactions.filter((one) => one.emoji === emoji),
      wide = size * 2.6 + widthOf(String(by.length), size, fonts)
    if (right - wide < 0 && right < width - size * 0.4) {
      right = width - size * 0.4
      row++
    }
    const pill = { emoji, by, x: right - wide, y: height - size * (0.9 + 2 * row), width: wide, height: size * 1.8 }
    right -= wide + size * 0.3
    return pill
  })
}

interface Chip extends Box {
  readonly says: string
  readonly colour: string
}
const chipHeight = 1.6,
  chipGap = 0.4
/** Chips in rows from the left. If there are too many, the last one says how many more there are. */
function chipsIn(item: Marked, width: number, mostRows: number, fonts: FontBook): readonly Chip[] {
  const size = extraSize(item),
    { tags = [] } = item
  const placed: (Chip & { readonly row: number })[] = []
  const put = (says: string, colour: string): boolean => {
    const last = placed.at(-1),
      text = fitted(says, width - size * 1.2, size, fonts),
      wide = Math.min(width, widthOf(text, size, fonts) + size * 1.2)
    let x = last === undefined ? 0 : last.x + last.width + size * chipGap,
      row = last?.row ?? 0
    if (x > 0 && x + wide > width) {
      x = 0
      row++
    }
    if (row >= mostRows) return false
    const y = row * size * (chipHeight + chipGap)
    placed.push({ says: text, colour, x, y, width: wide, height: size * chipHeight, row })
    return true
  }
  const shown = tags.findIndex(({ name, colour }) => !put(name, colour))
  if (shown === -1) return placed
  for (let left = shown; !put(`+${tags.length - left}`, '#e4e7ec'); left--) if (placed.pop() === undefined) break
  return placed
}

/** What of a text box is left for the label, and the tags below it. In a box that is too low they hang below the frame. */
export function boxWithTags(
  item: Marked,
  box: Box | undefined,
  fonts: FontBook,
): { readonly label: Box | undefined; readonly chips: readonly Chip[] } {
  const size = extraSize(item),
    row = size * (chipHeight + chipGap),
    pills = item.reactions === undefined ? [] : reactionPills(item, fonts)
  // The reactions lie over the lower edge.
  const covered = box === undefined || pills.length === 0 ? 0 : box.y + box.height - (item.height - size * 1.2),
    room =
      box === undefined || covered <= 0 || covered >= box.height / 2 ? box : { ...box, height: box.height - covered }
  if (item.tags === undefined) return { label: room, chips: [] }
  if (room === undefined || room.height < 3 * row || room.width < 4 * size) {
    const free = Math.min(item.width, ...pills.map(({ x }) => x - size * chipGap)),
      chips = chipsIn(item, Math.max(size * 4, free), 1, fonts)
    return { label: room, chips: chips.map((chip) => ({ ...chip, y: item.height + size * 0.3 })) }
  }
  const chips = chipsIn(item, room.width, Math.floor((room.height * 0.6) / row), fonts),
    height = Math.max(...chips.map((chip) => chip.y + chip.height)),
    top = room.y + room.height - height
  return {
    label: { ...room, height: room.height - height - size * chipGap },
    chips: chips.map((chip) => ({ ...chip, x: room.x + chip.x, y: top + chip.y })),
  }
}

/** The tags and the reactions of a frame, for the screen and for every export. Drawn last, over its edge. */
export function extraMarks(item: Marked, box: Box | undefined, fonts: FontBook): readonly Mark[] {
  if (item.tags === undefined && item.reactions === undefined) return []
  const size = extraSize(item),
    text = (x: number, y: number, says: string, more: Mark['at'] = {}): Mark => ({
      tag: 'text',
      at: { x, y, 'font-family': 'Arial, Liberation Sans, sans-serif', 'font-size': size, fill: '#192738', ...more },
      text: says,
    })
  const chips = boxWithTags(item, box, fonts).chips.flatMap(({ x, y, width, height, says, colour }) => [
    { tag: 'rect', at: { x, y, width, height, rx: size * 0.35, fill: colour } } satisfies Mark,
    text(x + size * 0.6, y + size * 1.15, says, isDark(colour) ? { fill: '#ffffff' } : {}),
  ])
  const pills = reactionPills(item, fonts).flatMap(({ emoji, by, x, y, width, height }) => [
    {
      tag: 'rect',
      at: { x, y, width, height, rx: height / 2, fill: '#ffffff', stroke: '#c3ccd6', 'stroke-width': size / 10 },
    } satisfies Mark,
    text(x + size * 0.5, y + size * 1.28, emoji, { 'font-family': emojiFont }),
    text(x + size * 2.1, y + size * 1.27, String(by.length)),
  ])
  return [...chips, ...pills]
}
