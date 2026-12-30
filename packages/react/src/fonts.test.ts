import { readFile } from 'node:fs/promises'
import { afterEach, expect, test, vi } from 'vitest'
import { loadBoardFonts } from './fonts.ts'

afterEach(() => vi.unstubAllGlobals())
/** A page with fonts of its own, and a server that has the fonts folder. */
function page(status: number) {
  const shown: unknown[] = [],
    asked: string[] = []
  vi.stubGlobal('document', { fonts: { add: (font: unknown) => shown.push(font) } })
  vi.stubGlobal(
    'FontFace',
    class {
      readonly family: string
      readonly look: object
      constructor(family: string, _bytes: Uint8Array, look: object) {
        this.family = family
        this.look = look
      }
    },
  )
  vi.stubGlobal('fetch', async (address: string) => {
    asked.push(address)
    const file = address.split('/').at(-1) ?? ''
    return new Response(await readFile(new URL(`../../engine/fonts/${file}`, import.meta.url)), { status })
  })
  return { shown, asked }
}

test('the page draws with the same font that its lines are measured with', async () => {
  const { shown, asked } = page(200),
    fonts = await loadBoardFonts('/some/fonts')
  expect(asked).toEqual(['/some/fonts/LiberationSans-Regular.ttf'])
  expect(shown).toMatchObject([{ family: 'Liberation Sans', look: { weight: '400', style: 'normal' } }])
  expect(fonts.arrived).toBe(1)
})
test('a page without its fonts says so', async () => {
  const { shown } = page(404)
  await expect(loadBoardFonts()).rejects.toThrow('The fonts did not arrive')
  expect(shown).toEqual([])
})
