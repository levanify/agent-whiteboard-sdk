import { type FontBook, fontFiles, fontsAsNeeded } from '@agent-whiteboard/engine'
import { phrase } from './language/phrase.ts'

/** Lets the page draw with the font that the lines were measured with. */
function show(file: string, bytes: Uint8Array<ArrayBuffer>): void {
  for (const { family, bold, italic } of fontFiles.filter((font) => font.file === file && font.squeeze === undefined))
    document.fonts.add(
      new FontFace(family, bytes, { weight: bold ? '700' : '400', style: italic ? 'italic' : 'normal' }),
    )
}
/** Loads the fonts the labels need, from the address where the fonts folder is served. */
export async function loadBoardFonts(folder = '/fonts'): Promise<FontBook> {
  const fonts = await fontsAsNeeded(async (file) => {
    const response = await fetch(`${folder}/${file}`)
    if (!response.ok) throw new Error(phrase('The font {file} did not arrive', { file }))
    const bytes = new Uint8Array(await response.arrayBuffer())
    show(file, bytes)
    return bytes
  })
  // Labels can be drawn as soon as there is one font. Others follow when a label needs them.
  await fonts.wantFor([{ key: { family: 'Arial', bold: false, italic: false }, letters: 'a' }])
  return fonts
}
