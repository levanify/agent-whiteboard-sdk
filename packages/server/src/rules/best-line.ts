/** The text that has the most of the words, cut to what is around the first of them. */
export function bestLine(words: string, terms: readonly string[]): string {
  let best = '',
    most = 0
  for (const line of words.split('\n')) {
    const lower = line.toLowerCase(),
      count = terms.filter((term) => lower.includes(term)).length
    if (count > most) {
      best = line
      most = count
    }
  }
  const at = Math.max(0, Math.min(...terms.map((term) => best.toLowerCase().indexOf(term)).filter((i) => i >= 0)) - 30)
  return `${at > 0 ? '…' : ''}${best.slice(at, at + 100)}${best.length > at + 100 ? '…' : ''}`
}
