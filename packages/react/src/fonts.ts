import { fontsAsNeeded, type FontBook } from '@agent-whiteboard/engine'

/** Loads the fonts the labels need, from the address where the fonts folder is served. */
export async function loadBoardFonts(folder = '/fonts'): Promise<FontBook> {
  const fonts = await fontsAsNeeded(async (file) => {
    const response = await fetch(`${folder}/${file}`)
    if (!response.ok) throw new Error(`The font ${file} did not arrive`)
    return new Uint8Array(await response.arrayBuffer())
  })
  // Labels can be drawn as soon as there is one font. Others follow when a label needs them.
  await fonts.wantFor([{ key: { family: 'Arial', bold: false, italic: false }, letters: 'a' }])
  return fonts
}
