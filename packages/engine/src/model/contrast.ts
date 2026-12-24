function lightness(colour: string): number {
  const [red, green, blue] = [1, 3, 5].map((at) => {
    const share = Number.parseInt(colour.slice(at, at + 2), 16) / 255
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * (red ?? 0) + 0.7152 * (green ?? 0) + 0.0722 * (blue ?? 0)
}
/** From 1, the same, to 21, black on white. As WCAG 2 counts it. */
export function contrastOf(a: string, b: string): number {
  const [low = 0, high = 0] = [lightness(a), lightness(b)].sort((x, y) => x - y)
  return (high + 0.05) / (low + 0.05)
}
/** One colour seen through another. */
export function mixed(top: string, share: number, under: string): string {
  const parts = [1, 3, 5].map((at) => {
    const [over, below] = [top, under].map((colour) => Number.parseInt(colour.slice(at, at + 2), 16))
    return Math.round((over ?? 0) * share + (below ?? 0) * (1 - share))
      .toString(16)
      .padStart(2, '0')
  })
  return `#${parts.join('')}`
}
