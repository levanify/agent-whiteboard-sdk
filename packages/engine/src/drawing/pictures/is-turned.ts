/** Whether a JPEG asks to be shown turned or mirrored. Its size and its dots are then not as a person sees them. */
export function isTurned(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 12 || view.getUint16(0) !== 0xffd8) return false
  for (let at = 2; at + 4 <= bytes.length && bytes[at] === 0xff && bytes[at + 1] !== 0xda; ) {
    const end = Math.min(bytes.length, at + 2 + view.getUint16(at + 2)),
      start = at + 10
    if (bytes[at + 1] === 0xe1 && start + 8 <= end && view.getUint32(at + 4) === 0x45786966) {
      const isLittle = bytes[start] === 0x49,
        list = start + view.getUint32(start + 4, isLittle)
      for (let entry = list + 2; entry + 12 <= end; entry += 12)
        if (view.getUint16(entry, isLittle) === 0x0112) return view.getUint16(entry + 8, isLittle) > 1
    }
    at = Math.max(at + 2, end)
  }
  return false
}
