import { bytesOfText } from '../xml/encoding.ts'
import { deflated, joined } from './bytes.ts'

const table = Uint32Array.from({ length: 256 }, (_, n) => {
  let value = n
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1
  return value
})
export function crc(bytes: Uint8Array): number {
  let value = 0xffffffff
  for (const byte of bytes) value = (table[(value ^ byte) & 255] ?? 0) ^ (value >>> 8)
  return (value ^ 0xffffffff) >>> 0
}
/** Numbers of two bytes, or of four where they are written as [number]. */
function numbers(...list: readonly (number | readonly [number])[]): Uint8Array {
  return Uint8Array.from(
    list.flatMap((n) =>
      typeof n === 'number'
        ? [n & 255, (n >>> 8) & 255]
        : [n[0] & 255, (n[0] >>> 8) & 255, (n[0] >>> 16) & 255, (n[0] >>> 24) & 255],
    ),
  )
}
/** The first of January 1980, so that the same board always gives the same file. */
const day = 33
const packed = 8,
  asIs = 0,
  utf8Names = 0x800

export interface ZipFile {
  readonly name: string
  readonly bytes: Uint8Array
}
export async function zip(files: readonly ZipFile[]): Promise<Uint8Array<ArrayBuffer>> {
  const contents: Uint8Array[] = [],
    list: Uint8Array[] = []
  let at = 0
  for (const { name, bytes } of files) {
    const smaller = await deflated(bytes, 'deflate-raw'),
      isPacked = smaller.length < bytes.length,
      data = isPacked ? smaller : bytes,
      called = bytesOfText(name)
    const about = numbers(
      20,
      utf8Names,
      isPacked ? packed : asIs,
      0,
      day,
      [crc(bytes)],
      [data.length],
      [bytes.length],
      called.length,
      0,
    )
    const head = joined([numbers([0x04034b50]), about, called])
    contents.push(head, data)
    list.push(numbers([0x02014b50], 20), about, numbers(0, 0, 0, [0], [at]), called)
    at += head.length + data.length
  }
  const index = joined(list)
  const end = numbers([0x06054b50], 0, 0, files.length, files.length, [index.length], [at], 0)
  return joined([...contents, index, end])
}
