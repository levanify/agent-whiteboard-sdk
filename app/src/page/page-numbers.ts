/** At most so many pages in one step, so that each keeps enough of the room to be read. */
export const mostPages = 40

/** The numbers in a text such as "1-3, 5", in order and each once, or nothing if it is not one or goes past the last. */
export function pageNumbers(text: string, last: number): readonly number[] | undefined {
  const numbers = new Set<number>()
  for (const part of text.split(/[,;]/)) {
    if (part.trim() === '') continue
    const [, from, to = from] = /^\s*(\d{1,6})\s*(?:[-\u2013]\s*(\d{1,6})\s*)?$/.exec(part) ?? [],
      [first, end] = [Number(from), Number(to)]
    if (from === undefined || first < 1 || end < first || end > last) return undefined
    for (let number = first; number <= end; number++) numbers.add(number)
  }
  return numbers.size === 0 ? undefined : [...numbers].sort((a, b) => a - b)
}
