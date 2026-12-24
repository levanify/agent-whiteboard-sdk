import { type FontFile, fontFiles } from '../drawing/fonts/font-files.data.ts'
import { standInFor } from '../drawing/fonts/stand-in.ts'
import { everyElement, textOf } from '../xml/element.ts'
import { readXml } from '../xml/read.ts'

export interface UsedFont extends FontFile {
  /** What the text calls it, which is the name of another font if ours stands in for that one. */
  readonly called: string
  readonly letters: ReadonlySet<number>
}

/** The fonts of ours that the text of an SVG needs, and the letters it needs of each. */
export function usedLetters(svg: string): readonly UsedFont[] {
  const used = new Map<string, FontFile & { readonly called: string; readonly letters: Set<number> }>()
  for (const one of everyElement(readXml(svg))) {
    if (one.name !== 'text') continue
    const look = one.attributes,
      called = look['font-family']?.split(',')[0]?.trim() ?? 'Arial',
      { family } = standInFor(called),
      isBold = look['font-weight'] === 'bold' || Number(look['font-weight']) >= 600,
      isItalic = look['font-style'] === 'italic'
    const file = fontFiles.find((font) => font.family === family && font.bold === isBold && font.italic === isItalic)
    if (file === undefined) continue
    const name = `${called} ${file.file}`,
      font = used.get(name) ?? { ...file, called, letters: new Set() }
    used.set(name, font)
    for (const letter of textOf(one)) font.letters.add(letter.codePointAt(0) ?? 0)
  }
  return [...used.values()]
}
