import { wavesOf, zigzag } from './jpeg-dct.ts'
import type { Pixels } from './pixels.ts'

/** How coarse each wave is, and how often each code length occurs: the usual tables that the standard prints. */
const usual = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51,
  87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101,
  72, 92, 95, 98, 112, 100, 103, 99,
]
/** A sixth of the usual coarseness: a picture that was a JPEG before does not lose more that a person sees. */
const steps = usual.map((step) => Math.max(1, Math.round(step * 0.16)))
const levels = {
  counts: [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0],
  symbols: Array.from({ length: 12 }, (_, i) => i),
}
const waveSymbols =
  '01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a' +
  '434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aa' +
  'b2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa'
const waves = {
  counts: [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d],
  symbols: Array.from({ length: 162 }, (_, i) => Number.parseInt(waveSymbols.slice(2 * i, 2 * i + 2), 16)),
}
interface Code {
  readonly bits: number
  readonly long: number
}
function codesOf({ counts, symbols }: { readonly counts: readonly number[]; readonly symbols: readonly number[] }) {
  const codes: Code[] = []
  let bits = 0,
    at = 0
  for (const [index, count] of counts.entries()) {
    for (let i = 0; i < count; i++) codes[symbols[at++] ?? 0] = { bits: bits++, long: index + 1 }
    bits <<= 1
  }
  return codes
}
const levelCodes = codesOf(levels),
  waveCodes = codesOf(waves)

/** The picture as a JPEG in full colour, for photos that would be many times as large as a PNG. */
export function jpegOf({ across, down, colours }: Pixels): Uint8Array<ArrayBuffer> {
  let out = new Uint8Array(65_536),
    size = 0,
    held = 0,
    count = 0
  const byte = (value: number): void => {
    if (size === out.length) {
      const larger = new Uint8Array(out.length * 2)
      larger.set(out)
      out = larger
    }
    out[size++] = value
  }
  const part = (mark: number, body: readonly number[]): void => {
    for (const one of [0xff, mark, (body.length + 2) >> 8, (body.length + 2) & 255, ...body]) byte(one)
  }
  const put = (bits: number, long: number): void => {
    for (let i = long - 1; i >= 0; i--) {
      held = (held << 1) | ((bits >> i) & 1)
      if (++count < 8) continue
      byte(held)
      if (held === 0xff) byte(0)
      held = 0
      count = 0
    }
  }
  const number = (value: number, codes: readonly Code[], zeros = 0): void => {
    const long = 32 - Math.clz32(Math.abs(value)),
      code = codes[(zeros << 4) | long] ?? { bits: 0, long: 0 }
    put(code.bits, code.long)
    put(value < 0 ? value + (1 << long) - 1 : value, long)
  }
  byte(0xff)
  byte(0xd8)
  part(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0])
  part(0xdb, [0, ...zigzag.map((place) => steps[place] ?? 1)])
  part(0xc0, [8, down >> 8, down & 255, across >> 8, across & 255, 3, ...[1, 2, 3].flatMap((id) => [id, 0x11, 0])])
  part(0xc4, [0, ...levels.counts, ...levels.symbols, 0x10, ...waves.counts, ...waves.symbols])
  part(0xda, [3, 1, 0, 2, 0, 3, 0, 0, 63, 0])
  const block = new Float32Array(64),
    before = [0, 0, 0]
  // Light, and how far blue and red are from it.
  const shares = [
    [0.299, 0.587, 0.114, -128],
    [-0.168736, -0.331264, 0.5, 0],
    [0.5, -0.418688, -0.081312, 0],
  ] as const
  for (let top = 0; top < down; top += 8)
    for (let left = 0; left < across; left += 8)
      for (const [plane, [red, green, blue, more]] of shares.entries()) {
        for (let i = 0; i < 64; i++) {
          // Past the edge the last dots go on.
          const at = (Math.min(down - 1, top + (i >> 3)) * across + Math.min(across - 1, left + (i & 7))) * 3
          block[i] = (colours[at] ?? 0) * red + (colours[at + 1] ?? 0) * green + (colours[at + 2] ?? 0) * blue + more
        }
        wavesOf(block)
        const wave = (k: number): number => {
          const place = zigzag[k] ?? 0
          return Math.round((block[place] ?? 0) / (steps[place] ?? 1))
        }
        const level = Math.max(-1023, Math.min(1023, wave(0)))
        number(level - (before[plane] ?? 0), levelCodes)
        before[plane] = level
        let zeros = 0
        for (let k = 1; k < 64; k++) {
          const value = Math.max(-1023, Math.min(1023, wave(k)))
          if (value === 0) {
            zeros++
            continue
          }
          for (; zeros > 15; zeros -= 16) number(0, waveCodes, 15)
          number(value, waveCodes, zeros)
          zeros = 0
        }
        if (zeros > 0) number(0, waveCodes)
      }
  if (count > 0) put((1 << (8 - count)) - 1, 8 - count)
  byte(0xff)
  byte(0xd9)
  return out.slice(0, size)
}
