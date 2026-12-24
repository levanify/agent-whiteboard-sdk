import { lostWidth } from '../drawing/fonts/lost-letters.ts'

const narrow = new Set("iIjltfr.,:;|!'`()[]/ -"),
  wide = new Set('mwMW@%')
/** From Hindi on, but not the signs that Arial has too. Our fonts have Hebrew and Arabic. */
const isFar = (code: number): boolean => code >= 0x900 && !(code >= 0x1e00 && code < 0x2600)
/** About how wide text in Arial is. Charts and cards are drawn without a font at hand. */
export function widthOf(text: string, size: number, bold = false): number {
  let width = 0
  for (const letter of text) {
    const code = letter.codePointAt(0) ?? 0
    if (isFar(code)) width += lostWidth(code, letter)
    else if (narrow.has(letter)) width += 0.31
    else if (wide.has(letter)) width += 0.88
    else width += letter >= 'A' && letter <= 'Z' ? 0.69 : 0.556
  }
  return width * size * (bold ? 1.06 : 1)
}

export function fitted(text: string, width: number, size = 12, bold = false): string {
  if (widthOf(text, size, bold) <= width) return text
  const letters = Array.from(text)
  let short = ''
  for (const letter of letters) {
    if (widthOf(`${short}${letter}…`, size, bold) > width) break
    short += letter
  }
  return `${short.trimEnd()}…`
}

/** The lines that a text takes, with the last one cut short if there are more than fit. */
export function wrapped(text: string, width: number, most: number, size = 12, bold = false): readonly string[] {
  const lines: string[] = []
  for (const paragraph of text.split(/\r\n?|\n/)) {
    let line = ''
    for (const word of paragraph.split(/(?<=\s)/)) {
      if (widthOf((line + word).trimEnd(), size, bold) <= width) {
        line += word
        continue
      }
      if (line !== '') lines.push(line.trimEnd())
      line = ''
      for (const letter of word) {
        if (line !== '' && widthOf(line + letter, size, bold) > width) {
          lines.push(line)
          line = ''
        }
        line += letter
      }
      if (lines.length > most) break
    }
    lines.push(line.trimEnd())
    if (lines.length > most) break
  }
  if (lines.length <= most) return lines
  return [...lines.slice(0, most - 1), fitted(`${lines[most - 1] ?? ''}…`, width, size, bold)]
}
