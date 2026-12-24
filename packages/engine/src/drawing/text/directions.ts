const rightward = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/
const letter = /\p{L}/u,
  digit = /\p{Nd}/u

export function levelsOf(text: string, rightToLeft: boolean): Uint8Array | undefined {
  if (!rightToLeft && !rightward.test(text)) return undefined
  const base = rightToLeft ? 1 : 0,
    levels = new Uint8Array(text.length).fill(255)
  let strong = base
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i)
    if (digit.test(c)) levels[i] = strong === 1 ? 2 : 0
    else if (rightward.test(c)) {
      strong = 1
      levels[i] = 1
    } else if (letter.test(c) || (c >= '\ud800' && c <= '\udfff')) {
      strong = 0
      levels[i] = base === 1 ? 2 : 0
    }
  }
  for (let i = 0; i < text.length; ) {
    if (levels[i] !== 255) {
      i++
      continue
    }
    let end = i
    while (end < text.length && levels[end] === 255) end++
    const before = i === 0 ? base : (levels[i - 1] ?? base),
      after = end === text.length ? base : (levels[end] ?? base)
    const numbers = before === 2 && after === 2 && end - i === 1 && /[.,:/]/.test(text.charAt(i))
    levels.fill(
      numbers
        ? 2
        : before === after && !(before === 2 && digit.test(text.charAt(i - 1)))
          ? before
          : before % 2 === 1 && after === 2
            ? 1
            : base,
      i,
      end,
    )
    i = end
  }
  return levels
}
export function visualOrder<T extends { readonly level: number }>(items: readonly T[]): readonly T[] {
  const highest = items.reduce((most, i) => Math.max(most, i.level), 0)
  if (highest === 0) return items
  const out = [...items]
  for (let level = highest; level >= 1; level--) {
    for (let i = 0; i < out.length; ) {
      if ((out[i]?.level ?? 0) < level) {
        i++
        continue
      }
      let end = i
      while (end < out.length && (out[end]?.level ?? 0) >= level) end++
      out.splice(i, end - i, ...out.slice(i, end).reverse())
      i = end
    }
  }
  return out
}
