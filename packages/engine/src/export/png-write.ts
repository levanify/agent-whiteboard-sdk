import { bytesOfText } from '../xml/encoding.ts'
import { deflated, joined } from './bytes.ts'
import type { Pixels } from './pixels.ts'
import { crc } from './zip.ts'

const four = (n: number): Uint8Array => Uint8Array.of(n >>> 24, n >>> 16, n >>> 8, n)
function part(name: string, data: Uint8Array): Uint8Array {
  const body = joined([bytesOfText(name), data])
  return joined([four(data.length), body, four(crc(body))])
}
/** The dots as a PNG, with how solid each one is if some are not. */
export async function pngOf({ across, down, colours, solid, isSolid }: Pixels): Promise<Uint8Array<ArrayBuffer>> {
  const each = isSolid ? 3 : 4,
    line = across * each,
    rows = new Uint8Array((line + 1) * down)
  for (let y = 0; y < down; y++) {
    const start = y * (line + 1)
    // Each number is written as the difference from the one above it, which packs better.
    rows[start] = 2
    for (let x = 0; x < across; x++) {
      const dot = y * across + x
      for (let i = 0; i < each; i++) {
        const value = (at: number): number => (at < 0 ? 0 : ((i === 3 ? solid[at] : colours[at * 3 + i]) ?? 0))
        rows[start + 1 + x * each + i] = value(dot) - value(dot - across)
      }
    }
  }
  return joined([
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10),
    part('IHDR', joined([four(across), four(down), Uint8Array.of(8, isSolid ? 2 : 6, 0, 0, 0)])),
    part('IDAT', await deflated(rows, 'deflate')),
    part('IEND', new Uint8Array()),
  ])
}
