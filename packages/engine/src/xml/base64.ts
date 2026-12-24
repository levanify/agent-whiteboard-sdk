const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
export function base64(bytes: Uint8Array): string {
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += 3) {
    const all = ((bytes[i] ?? 0) << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0),
      left = bytes.length - i
    parts.push(
      letters.charAt((all >> 18) & 63),
      letters.charAt((all >> 12) & 63),
      left > 1 ? letters.charAt((all >> 6) & 63) : '=',
      left > 2 ? letters.charAt(all & 63) : '=',
    )
  }
  return parts.join('')
}
export function fromBase64(text: string): Uint8Array {
  const values = new Uint8Array(128),
    plain = text.replace(/(?<!=)=+$/, '')
  for (let i = 0; i < letters.length; i++) values[letters.charCodeAt(i)] = i
  const bytes = new Uint8Array(Math.floor((plain.length * 3) / 4))
  for (let i = 0, at = 0; i < plain.length; i += 4) {
    const all =
      ((values[plain.charCodeAt(i)] ?? 0) << 18) |
      ((values[plain.charCodeAt(i + 1)] ?? 0) << 12) |
      ((values[plain.charCodeAt(i + 2)] ?? 0) << 6) |
      (values[plain.charCodeAt(i + 3)] ?? 0)
    for (const shift of [16, 8, 0]) if (at < bytes.length) bytes[at++] = (all >> shift) & 255
  }
  return bytes
}
