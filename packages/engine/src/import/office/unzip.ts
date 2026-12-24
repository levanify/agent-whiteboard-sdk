import { inflated } from '../../export/bytes.ts'
import { crc } from '../../export/zip.ts'
import { textOfBytes } from '../../xml/encoding.ts'
import { Unreadable } from './unreadable.ts'

const mostFiles = 20_000,
  /** One part, and all parts that are read together, after they are unpacked. */
  mostPart = 64 * 1024 * 1024,
  mostAll = 256 * 1024 * 1024,
  asIs = 0,
  packed = 8

interface Entry {
  readonly from: number
  readonly packed: number
  readonly size: number
  readonly crc: number
  readonly how: number
}
const broken = () => new Unreadable('invalid', 'This file is damaged. Open it in its own program and save it again')
const tooLarge = () =>
  new Unreadable('too_large', 'What is packed in this file is too large. Save a smaller file with only what you need')

/** The files in a zip file. A part is only unpacked when it is asked for, and never further than the limits. */
export class Zip {
  readonly #bytes: Uint8Array
  readonly #entries: ReadonlyMap<string, Entry>
  #left = mostAll
  constructor(bytes: Uint8Array) {
    this.#bytes = bytes
    this.#entries = listed(bytes)
  }
  has(name: string): boolean {
    return this.#entries.has(name.toLowerCase())
  }
  get names(): readonly string[] {
    return [...this.#entries.keys()]
  }
  sizeOf(name: string): number {
    return this.#entries.get(name.toLowerCase())?.size ?? 0
  }
  async read(name: string): Promise<Uint8Array | undefined> {
    const entry = this.#entries.get(name.toLowerCase())
    if (entry === undefined) return undefined
    const { size, how } = entry
    if (size > mostPart || size > this.#left) throw tooLarge()
    this.#left -= size
    const data = this.#dataOf(entry)
    // It says how large it is. One that says too little is cut off there, and is then not what it says.
    const bytes = how === asIs ? data : how === packed ? await inflated(data, size, 'deflate-raw') : undefined
    if (bytes === undefined || bytes.length !== size || crc(bytes) !== entry.crc) throw broken()
    return bytes
  }
  #dataOf({ from, packed: length }: Entry): Uint8Array {
    const view = viewOf(this.#bytes)
    if (from + 30 > this.#bytes.length || view.getUint32(from, true) !== 0x04034b50) throw broken()
    const start = from + 30 + view.getUint16(from + 26, true) + view.getUint16(from + 28, true)
    if (start + length > this.#bytes.length) throw broken()
    return this.#bytes.subarray(start, start + length)
  }
}
const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

function listed(bytes: Uint8Array): ReadonlyMap<string, Entry> {
  const view = viewOf(bytes),
    entries = new Map<string, Entry>()
  let end = bytes.length - 22
  for (const least = Math.max(0, end - 65_535); end >= least && view.getUint32(end, true) !== 0x06054b50; ) end--
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) throw broken()
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  if (count > mostFiles || at === 0xffffffff) throw tooLarge()
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) throw broken()
    const long = view.getUint16(at + 28, true),
      name = textOfBytes(bytes.subarray(at + 46, at + 46 + long))
        .replaceAll('\\', '/')
        .replace(/^\/+/, '')
    if ((view.getUint16(at + 8, true) & 1) === 1)
      throw new Unreadable('unsupported', 'This file has a password. Save it without one first')
    // Two files with one name are a trick to show one thing to a check and another to a person.
    if (entries.has(name.toLowerCase())) throw broken()
    entries.set(name.toLowerCase(), {
      how: view.getUint16(at + 10, true),
      crc: view.getUint32(at + 16, true),
      packed: view.getUint32(at + 20, true),
      size: view.getUint32(at + 24, true),
      from: view.getUint32(at + 42, true),
    })
    at += 46 + long + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  return entries
}
