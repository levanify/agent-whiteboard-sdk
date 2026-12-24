export interface PictureSize {
  readonly type: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/bmp'
  readonly across: number
  readonly down: number
  readonly width: number
  readonly height: number
}
type Basic = Omit<PictureSize, 'width' | 'height'> & { readonly dotsPerInch?: number }

const text = (bytes: Uint8Array, from: number, length: number): string =>
  Array.from(bytes.subarray(from, from + length))
    .map((b) => String.fromCharCode(b))
    .join('')
function png(bytes: Uint8Array, view: DataView): Basic | undefined {
  if (bytes.length < 33 || view.getUint32(0) !== 0x89504e47 || text(bytes, 12, 4) !== 'IHDR') return undefined
  let dotsPerInch: number | undefined
  for (let at = 8; at + 12 <= bytes.length; ) {
    const length = view.getUint32(at),
      name = text(bytes, at + 4, 4)
    if (name === 'pHYs' && at + 17 <= bytes.length && bytes[at + 16] === 1)
      dotsPerInch = view.getUint32(at + 8) * 0.0254
    if (name === 'IDAT' || name === 'IEND') break
    at += 12 + length
  }
  return {
    type: 'image/png',
    across: view.getUint32(16),
    down: view.getUint32(20),
    ...(dotsPerInch === undefined ? {} : { dotsPerInch }),
  }
}
function jpeg(bytes: Uint8Array, view: DataView): Basic | undefined {
  if (bytes.length < 12 || view.getUint16(0) !== 0xffd8) return undefined
  let dotsPerInch: number | undefined
  for (let at = 2; at + 4 <= bytes.length; ) {
    if (bytes[at] !== 0xff) return undefined
    const mark = bytes[at + 1] ?? 0
    if (mark === 0xff) {
      at++
      continue
    }
    if (mark === 0x01 || (mark >= 0xd0 && mark <= 0xd8)) {
      at += 2
      continue
    }
    const length = view.getUint16(at + 2)
    if (mark === 0xe0 && at + 14 <= bytes.length && text(bytes, at + 4, 4) === 'JFIF') {
      const unit = bytes[at + 11],
        dots = view.getUint16(at + 12)
      dotsPerInch = unit === 1 ? dots : unit === 2 ? dots * 2.54 : undefined
    }
    if (mark >= 0xc0 && mark <= 0xcf && mark !== 0xc4 && mark !== 0xc8 && mark !== 0xcc)
      return at + 9 > bytes.length
        ? undefined
        : {
            type: 'image/jpeg',
            down: view.getUint16(at + 5),
            across: view.getUint16(at + 7),
            ...(dotsPerInch === undefined ? {} : { dotsPerInch }),
          }
    if (mark === 0xda || mark === 0xd9 || length < 2) return undefined
    at += 2 + length
  }
  return undefined
}
function gif(bytes: Uint8Array, view: DataView): Basic | undefined {
  return bytes.length >= 13 && /^GIF8[79]a$/.test(text(bytes, 0, 6))
    ? { type: 'image/gif', across: view.getUint16(6, true), down: view.getUint16(8, true) }
    : undefined
}
function bmp(bytes: Uint8Array, view: DataView): Basic | undefined {
  if (bytes.length < 30 || text(bytes, 0, 2) !== 'BM' || view.getUint32(14, true) < 40) return undefined
  const perMetre = bytes.length >= 46 ? view.getInt32(38, true) : 0
  return {
    type: 'image/bmp',
    across: Math.abs(view.getInt32(18, true)),
    down: Math.abs(view.getInt32(22, true)),
    ...(perMetre > 0 ? { dotsPerInch: perMetre * 0.0254 } : {}),
  }
}
export function pictureSize(bytes: Uint8Array): PictureSize | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    read = png(bytes, view) ?? jpeg(bytes, view) ?? gif(bytes, view) ?? bmp(bytes, view)
  if (read === undefined || read.across === 0 || read.down === 0) return undefined
  const dots =
    read.dotsPerInch !== undefined && read.dotsPerInch >= 20 && read.dotsPerInch <= 2_400 ? read.dotsPerInch : 96
  return {
    type: read.type,
    across: read.across,
    down: read.down,
    width: (read.across * 72) / dots,
    height: (read.down * 72) / dots,
  }
}
