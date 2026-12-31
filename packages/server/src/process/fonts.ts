import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { loadFonts, mustBe } from '@agent-whiteboard/engine'
import { Context, Effect, Layer, Schema } from 'effect'
import { fontAt } from '../rules/font-at.ts'
import { type Fault, made } from './fault.ts'

const number = Schema.declare((one): one is (...given: readonly number[]) => number => typeof one === 'function')
const harfbuzz = Schema.Struct({
  memory: Schema.instanceOf(WebAssembly.Memory),
  ...{ _initialize: number, malloc: number, free: number },
  ...{ hb_blob_create: number, hb_blob_destroy: number, hb_blob_get_length: number, hb_blob_get_data: number },
  ...{ hb_face_create: number, hb_face_destroy: number, hb_face_reference_blob: number },
  ...{ hb_set_add: number, hb_subset_input_create_or_fail: number, hb_subset_input_destroy: number },
  ...{ hb_subset_input_unicode_set: number, hb_subset_or_fail: number },
})
type Harfbuzz = typeof harfbuzz.Type

/** The same font with only what these letters need. Nothing if it cannot be made. */
function cutDown(hb: Harfbuzz, font: Uint8Array, letters: ReadonlySet<number>): Uint8Array | undefined {
  const at = hb.malloc(font.length)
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
  return bytes.length === 0 ? undefined : bytes
}

/** The fonts of the engine, and what cuts them down. Both are loaded once, by the first job that needs them. */
export class Fonts extends Context.Service<
  Fonts,
  {
    readonly all: Effect.Effect<Awaited<ReturnType<typeof loadFonts>>, Fault>
    /** A font with only what these letters need, so that a file with a few words stays small. */
    readonly cutDown: (file: string, letters: ReadonlySet<number>) => Effect.Effect<Uint8Array, Fault>
  }
>()('whiteboard/Fonts') {
  static readonly layer = Layer.effect(
    Fonts,
    Effect.gen(function* () {
      const all = yield* Effect.cached(made(() => loadFonts((file) => readFile(fontAt(file))))),
        cutter = yield* Effect.cached(
          Effect.gen(function* () {
            const file = fileURLToPath(import.meta.resolve('harfbuzzjs/dist/harfbuzz-subset.wasm')),
              bytes = yield* made(() => readFile(file)),
              { instance } = yield* made(() => WebAssembly.instantiate(bytes)),
              hb = mustBe(harfbuzz, instance.exports)
            hb._initialize()
            return hb
          }),
        )
      return Fonts.of({
        all,
        cutDown: Effect.fnUntraced(function* (file, letters) {
          const hb = yield* cutter,
            font = yield* made(() => readFile(fontAt(file)))
          return cutDown(hb, font, letters) ?? (yield* Effect.die(new Error('The font could not be cut down')))
        }),
      })
    }),
  )
}
