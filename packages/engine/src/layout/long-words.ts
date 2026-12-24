import { LineBreaker } from 'linebreak'

interface Piece {
  readonly text: string
  readonly bold: boolean
}
/** Letters never get smaller than this part of the size that somebody chose. What is longer still is broken. */
const least = 0.6
/** Thai, Burmese and Khmer have no spaces between words, so a line may end inside what looks like one word. */
const unspaced = /[\u0e00-\u0e7f\u1000-\u109f\u1780-\u17ff]/

/** The parts of a word between the places where a line may end. */
function partsOf(word: string): readonly (readonly [from: number, to: number])[] {
  const breaker = new LineBreaker(word),
    parts: (readonly [number, number])[] = []
  let from = 0
  for (let next = breaker.nextBreak(); next !== null; next = breaker.nextBreak()) {
    parts.push([from, next.position])
    from = next.position
  }
  return parts
}
/** How wide the widest word is, at size 1. Words that surely fit in the room are not measured. */
function widest(
  lines: readonly (readonly Piece[])[],
  room: number,
  width: (text: string, bold: boolean) => number,
): number {
  let most = 0
  for (const pieces of lines) {
    const line = pieces.map(({ text }) => text).join('')
    for (const { 0: word, index } of line.matchAll(/\S+/g)) {
      // No letter is much wider than it is high. For an address the other words do not get smaller.
      if (word.length < room || unspaced.test(word) || word.includes('/')) continue
      for (const [from, to] of partsOf(word)) {
        if (to - from < room) continue
        let start = 0,
          sum = 0
        for (const { text, bold } of pieces) {
          const inside = text.slice(Math.max(0, index + from - start), Math.max(0, index + to - start))
          if (inside !== '') sum += width(inside, bold)
          start += text.length
        }
        most = Math.max(most, sum)
      }
    }
  }
  return most
}
/** Room and letters that no word has to be broken for: first some of the free edge on both sides, then a smaller size. */
export function roomForWords(
  lines: readonly (readonly Piece[])[],
  { width: room, edge, size }: { readonly width: number; readonly edge: number; readonly size: number },
  width: (text: string, bold: boolean) => number,
): { readonly wider: number; readonly size: number } {
  const usual = { wider: 0, size }
  if (room <= 0) return usual
  // A little more, because PowerPoint and other programs measure letters in their own way and would break the word.
  const wide = widest(lines, room / size, width) * size * 1.04
  if (wide <= room) return usual
  const wider = Math.min(edge, (wide - room) / 2),
    share = (room + 2 * wider) / wide
  if (share >= 1) return { wider, size }
  return share < least ? usual : { wider, size: Math.floor(size * share * 100) / 100 }
}
