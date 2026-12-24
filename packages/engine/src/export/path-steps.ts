const numbersOf: Readonly<Record<string, number>> = { M: 2, L: 2, H: 1, V: 1, C: 6, Q: 4, Z: 0 }
export interface PathStep {
  readonly kind: 'M' | 'L' | 'C' | 'Q' | 'Z'
  /** Points from the start of the path's own axes, x before y. */
  readonly at: readonly number[]
}

/** The steps of an SVG path without its short forms, or nothing if there is one of a kind that boards do not draw. */
export function pathSteps(d: string): readonly PathStep[] | undefined {
  const steps: PathStep[] = []
  let x = 0,
    y = 0,
    startX = 0,
    startY = 0
  for (const [, letter = '', rest = ''] of d.matchAll(/([a-df-zA-DF-Z])([^a-df-zA-DF-Z]*)/g)) {
    const kind = letter.toUpperCase(),
      isRelative = letter !== kind,
      size = numbersOf[kind],
      all = (rest.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? []).map(Number)
    if (size === undefined) return undefined
    if (kind === 'Z') {
      steps.push({ kind, at: [] })
      x = startX
      y = startY
      continue
    }
    for (let i = 0; i + size <= all.length; i += size) {
      const step = all.slice(i, i + size),
        fromX = isRelative ? x : 0,
        fromY = isRelative ? y : 0
      if (kind === 'H') step.push(y - fromY)
      if (kind === 'V') step.unshift(x - fromX)
      const at = step.map((n, j) => n + (j % 2 === 0 ? fromX : fromY))
      x = at.at(-2) ?? x
      y = at.at(-1) ?? y
      if (kind === 'M' && i === 0) {
        startX = x
        startY = y
        steps.push({ kind, at })
      } else steps.push({ kind: kind === 'C' || kind === 'Q' ? kind : 'L', at })
    }
  }
  return steps
}
