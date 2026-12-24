/** Whether a colour such as #192738 needs light letters on it. */
export function isDark(colour: string): boolean {
  if (!colour.startsWith('#')) return false
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16))
  return red * 0.299 + green * 0.587 + blue * 0.114 < 128
}
