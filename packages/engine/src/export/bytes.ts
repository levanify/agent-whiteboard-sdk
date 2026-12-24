type Bytes = Uint8Array<ArrayBuffer>

export function joined(parts: readonly Uint8Array[]): Bytes {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }
  return all
}
const streamOf = (bytes: Uint8Array): ReadableStream<Bytes> => new Blob([new Uint8Array(bytes)]).stream()

export async function deflated(bytes: Uint8Array, format: 'deflate' | 'deflate-raw'): Promise<Bytes> {
  return new Uint8Array(await new Response(streamOf(bytes).pipeThrough(new CompressionStream(format))).arrayBuffer())
}
/** Opens packed bytes, or gives nothing if they are broken or longer than they may be. */
export async function inflated(
  bytes: Uint8Array,
  most: number,
  format: 'deflate' | 'deflate-raw' = 'deflate',
): Promise<Bytes | undefined> {
  const reader = streamOf(bytes).pipeThrough(new DecompressionStream(format)).getReader()
  const parts: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return joined(parts)
      size += value.length
      if (size > most) {
        await reader.cancel()
        return undefined
      }
      parts.push(value)
    }
  } catch {
    return undefined
  }
}
