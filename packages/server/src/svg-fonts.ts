import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { mustBe, usedLetters } from '@agent-whiteboard/engine'
import { Schema } from 'effect'
import { fontAt } from './picture.ts'

const number = Schema.declare((one): one is (...given: readonly number[]) => number => typeof one === 'function')
const harfbuzz = Schema.Struct({
  memory: Schema.instanceOf(WebAssembly.Memory),
  ...{ _initialize: number, malloc: number, free: number },
  ...{ hb_blob_create: number, hb_blob_destroy: number, hb_blob_get_length: number, hb_blob_get_data: number },
  ...{ hb_face_create: number, hb_face_destroy: number, hb_face_reference_blob: number },
  ...{ hb_set_add: number, hb_subset_input_create_or_fail: number, hb_subset_input_destroy: number },
  ...{ hb_subset_input_unicode_set: number, hb_subset_or_fail: number },
})
async function load() {
  const file = fileURLToPath(import.meta.resolve('harfbuzzjs/dist/harfbuzz-subset.wasm')),
    { instance } = await WebAssembly.instantiate(await readFile(file)),
    hb = mustBe(harfbuzz, instance.exports)
  hb._initialize()
  return hb
}
let loaded: ReturnType<typeof load> | undefined

/** The same font with only what these letters need, so that a file with a few words stays small. */
async function cutDown(font: Uint8Array, letters: ReadonlySet<number>): Promise<Uint8Array> {
  loaded ??= load()
  const hb = await loaded,
    at = hb.malloc(font.length)
  new Uint8Array(hb.memory.buffer).set(font, at)
  const blob = hb.hb_blob_create(at, font.length, 2, 0, 0),
    face = hb.hb_face_create(blob, 0),
    input = hb.hb_subset_input_create_or_fail()
  const wanted = hb.hb_subset_input_unicode_set(input)
  for (const letter of letters) hb.hb_set_add(wanted, letter)
  const small = hb.hb_subset_or_fail(face, input),
    out = small === 0 ? 0 : hb.hb_face_reference_blob(small)
  const from = out === 0 ? 0 : hb.hb_blob_get_data(out, 0),
    bytes = new Uint8Array(hb.memory.buffer).slice(from, from + (out === 0 ? 0 : hb.hb_blob_get_length(out)))
  if (out !== 0) hb.hb_blob_destroy(out)
  if (small !== 0) hb.hb_face_destroy(small)
  hb.hb_subset_input_destroy(input)
  hb.hb_face_destroy(face)
  hb.hb_blob_destroy(blob)
  hb.free(at)
  if (bytes.length === 0) throw new Error('The font could not be cut down')
  return bytes
}

/** An SVG with the letters it uses inside, because a computer may not have the fonts that the lines were measured with. */
export async function withFonts(svg: Uint8Array): Promise<Uint8Array> {
  const text = Buffer.from(svg).toString('utf8')
  const rules = await Promise.all(
    usedLetters(text).map(async ({ family, called, bold, italic, file, letters }) => {
      const bytes = await cutDown(await readFile(fontAt(file)), letters),
        // The computer's own Arial comes before the font that stands in for it.
        own = called === family ? '' : `local("${called}${bold ? ' Bold' : ''}${italic ? ' Italic' : ''}"),`
      return `@font-face{font-family:"${called}";font-weight:${bold ? 700 : 400};font-style:${italic ? 'italic' : 'normal'};src:${own}url(data:font/ttf;base64,${Buffer.from(bytes).toString('base64')})}`
    }),
  )
  if (rules.length === 0) return svg
  const inside = text.indexOf('>', text.indexOf('<svg')) + 1
  return Buffer.from(`${text.slice(0, inside)}<style>${rules.join('')}</style>${text.slice(inside)}`)
}
