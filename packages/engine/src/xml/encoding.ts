const encoder = new TextEncoder(),
  decoder = new TextDecoder('utf-8', { ignoreBOM: true }),
  strict = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true })

export const bytesOfText = (text: string): Uint8Array => encoder.encode(text)
export const textOfBytes = (bytes: Uint8Array): string => decoder.decode(bytes)
export function strictUtf8(bytes: Uint8Array): string | undefined {
  try {
    return strict.decode(bytes)
  } catch (error) {
    if (error instanceof TypeError) return undefined
    throw error
  }
}
