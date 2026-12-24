import type { ShapedGlyph } from './font-face.ts'
import { letterWidths } from './letter-widths.data.ts'

const steps = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
  bolder = 1.12,
  joiner = 0x200d

const widths = new Map(
  letterWidths.flatMap(([first, row]) => Array.from(row, (step, i) => [first + i, steps.indexOf(step) / 20] as const)),
)
/** Chinese, Japanese and Korean, which all fonts draw in squares. */
const square =
  /[\u1100-\u115f\u2e80-\u303e\u3041-\u4dbf\u4e00-\ua4cf\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{17000}-\u{18dff}\u{1b000}-\u{1b2ff}\u{20000}-\u{3fffd}]/u
const half = /[\uff61-\uffdc]/u
const pictures = /[\p{Extended_Pictographic}\u{1f1e6}-\u{1f1ff}\u20e3]/u
const flag = /[\u{1f1e6}-\u{1f1ff}]/u
/** The later parts of a Korean syllable, skin colours and the letters of regional flags. */
const inside = /[\p{Mn}\p{Me}\u1160-\u11ff\ud7b0-\ud7fb\u{e0020}-\u{e007f}]|[\u{1f3fb}-\u{1f3ff}]/u
/** Thai and Lao vowels that are written before the letter they belong to, and signs that put the next letter below. */
const leading = /[\u0e40-\u0e44\u0ec0-\u0ec4\u094d\u09cd\u0a4d\u0acd\u0b4d\u0c4d\u0ccd\u0d4d\u0dca\u1039\u17d2]/u
/** Signs that may not start a line. */
const trailing = /[\p{M}\u0e2f\u0e30\u0e32\u0e33\u0e45\u0e46\u0eaf\u0eb0\u0eb2\u0eb3\u0ec6\u104a\u104b\u17d4-\u17d6]/u

/** Names the letters of a file or a picture that no font of ours has. */
export const lackingSays = (missing: readonly string[]): string =>
  `The fonts here lack ${missing.slice(0, 20).join(' ')}${missing.length > 20 ? ` and ${missing.length - 20} more characters` : ''}, so they show as empty boxes`

/** How wide one letter is in ems, for one that none of our fonts has. */
export const lostWidth = (code: number, shown: string): number =>
  widths.get(code) ??
  (inside.test(shown)
    ? 0
    : square.test(shown)
      ? 1
      : half.test(shown)
        ? 0.5
        : // Emoji are one em wide on a Mac and wider elsewhere.
          pictures.test(shown)
          ? 1.4
          : 1.25)

/**
 * Glyphs in the place of letters that none of our fonts has. The screen draws them with a font of the computer, so
 * they get at least the room that such a font needs. All of a cluster counts at its start, and lines do not break in
 * it. These rules are our own, because Intl.Segmenter does not cut the same way in every browser and on the server.
 */
export function lostLetters(text: string, from: number, to: number, isBold: boolean): ShapedGlyph[] {
  const glyphs: ShapedGlyph[] = []
  let start = from,
    before = from === 0 ? 0 : text.charCodeAt(from - 1),
    isHalfFlag = false
  for (let i = from; i < to; ) {
    const code = text.codePointAt(i) ?? 0,
      shown = String.fromCodePoint(code)
    if (code !== joiner && !(code >= 0xfe00 && code <= 0xfe0f)) {
      const isPart: boolean = (before === joiner && pictures.test(shown)) || (isHalfFlag && flag.test(shown))
      const joins = isPart || inside.test(shown) || trailing.test(shown) || leading.test(String.fromCodePoint(before))
      if (!joins) start = i
      const wide = isPart ? 0 : lostWidth(code, shown) * (isBold && widths.has(code) ? bolder : 1)
      glyphs.push({ id: 0, advance: wide, right: 0, up: 0, from: start })
      isHalfFlag = !isPart && flag.test(shown)
    }
    before = code
    i += shown.length
  }
  return glyphs
}
