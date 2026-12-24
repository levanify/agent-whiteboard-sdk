const letters = new TextEncoder().encode('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'),
  equals = '='.charCodeAt(0)
const values = new Uint8Array(128)
for (const [value, letter] of letters.entries()) values[letter] = value

/** What newer browsers and Node have of their own. It is many times faster. */
interface Native {
  readonly to: (bytes: Uint8Array) => string
  readonly from: (text: string) => Uint8Array
}
interface NodeBuffer {
  readonly from: {
    (bytes: ArrayBufferLike, start: number, length: number): { readonly toString: (as: 'base64') => string }
    (text: string, as: 'base64'): Uint8Array
  }
}
function find(): Native | undefined {
  const array = Uint8Array as { readonly fromBase64?: Native['from']; readonly prototype: { toBase64?: () => string } },
    { fromBase64 } = array,
    { toBase64 } = array.prototype
  if (fromBase64 !== undefined && toBase64 !== undefined)
    return { to: (bytes) => toBase64.call(bytes), from: (text) => fromBase64.call(array, text) }
  const { Buffer: node } = globalThis as { readonly Buffer?: NodeBuffer }
  return (
    node && {
      to: (bytes) => node.from(bytes.buffer, bytes.byteOffset, bytes.length).toString('base64'),
      from: (text) => new Uint8Array(node.from(text, 'base64')),
    }
  )
}
const native = find()

/** A board opens only after each of its pictures went through here and through fromBase64. */
export function base64(bytes: Uint8Array): string {
  return native?.to(bytes) ?? slowBase64(bytes)
}
/** Of what is not base64 it makes some bytes or other. Whoever must know encodes them again and compares. */
export function fromBase64(text: string): Uint8Array {
  try {
    return native?.from(text) ?? slowFromBase64(text)
  } catch {
    return slowFromBase64(text)
  }
}
/** Fills bytes and not strings. */
export function slowBase64(bytes: Uint8Array): string {
  const text = new Uint8Array(4 * Math.ceil(bytes.length / 3))
  for (let i = 0, at = 0; i < bytes.length; i += 3) {
    const all = ((bytes[i] ?? 0) << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0),
      left = bytes.length - i
    text[at++] = letters[(all >> 18) & 63] ?? 0
    text[at++] = letters[(all >> 12) & 63] ?? 0
    text[at++] = left > 1 ? (letters[(all >> 6) & 63] ?? 0) : equals
    text[at++] = left > 2 ? (letters[all & 63] ?? 0) : equals
  }
  return new TextDecoder().decode(text)
}
export function slowFromBase64(text: string): Uint8Array {
  let end = text.length
  while (end > 0 && text.charCodeAt(end - 1) === equals) end--
  const valueAt = (i: number) => (i < end ? (values[text.charCodeAt(i)] ?? 0) : 0),
    bytes = new Uint8Array(Math.floor((end * 3) / 4))
  // What is written after the end of the bytes is dropped.
  for (let i = 0, at = 0; i < end; i += 4) {
    const all = (valueAt(i) << 18) | (valueAt(i + 1) << 12) | (valueAt(i + 2) << 6) | valueAt(i + 3)
    bytes[at++] = all >> 16
    bytes[at++] = all >> 8
    bytes[at++] = all
  }
  return bytes
}
