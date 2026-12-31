/** Values that a JSON Schema allows, and a choice of a few of them that shows as much as all. */
export interface Shape {
  readonly type?: string
  readonly const?: unknown
  readonly enum?: readonly unknown[]
  readonly anyOf?: readonly Shape[]
  readonly oneOf?: readonly Shape[]
  readonly allOf?: readonly Shape[]
  readonly properties?: Readonly<Record<string, Shape>>
  readonly required?: readonly string[]
  readonly additionalProperties?: Shape | boolean
  readonly items?: Shape | false
  readonly prefixItems?: readonly Shape[]
  readonly minItems?: number
  readonly maxItems?: number
  readonly minLength?: number
  readonly maxLength?: number
  readonly pattern?: string
  readonly minimum?: number
  readonly maximum?: number
  readonly exclusiveMinimum?: number
  readonly exclusiveMaximum?: number
  readonly $ref?: string
  readonly $defs?: Readonly<Record<string, Shape>>
}
export type Fields = Readonly<Record<string, unknown>>

/** A number from 0 up to 1, always the same ones for a seed. */
export function dice(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296
  }
}
export const seedOf = (text: string): number => {
  let seed = 7
  for (const letter of text) seed = (Math.imul(seed, 31) + (letter.codePointAt(0) ?? 0)) | 0
  return seed
}

export const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
export const branchesOf = (shape: Shape): readonly Shape[] | undefined => shape.anyOf ?? shape.oneOf
const words = [
  'Words',
  'A',
  '#1f5eff',
  'none',
  '2026-07-03',
  'https://example.com/a?b=c#d',
  '=1+1',
  '👍',
  'M0 0L10 10Z',
  'aGVsbG8=',
  'image/png',
]
function textFor({ pattern, minLength = 0, maxLength = Number.POSITIVE_INFINITY }: Shape, n: number): string {
  const letter = pattern?.match(/^\^([a-z]_)/)?.[1]
  if (letter !== undefined) return `${letter}${n + 1}`
  const rule = pattern === undefined ? undefined : ruleOf(pattern),
    fitting = words.filter(
      (word) => word.length >= minLength && word.length <= maxLength && (rule?.test(word) ?? true),
    ),
    word = fitting[0] ?? 'a'.repeat(minLength)
  const counted = `${word} ${n + 1}`
  return n > 0 && counted.length <= maxLength && (rule?.test(counted) ?? true) ? counted : (fitting[n] ?? word)
}
function ruleOf(pattern: string): RegExp {
  try {
    return new RegExp(pattern, 'u')
  } catch {
    return new RegExp(pattern)
  }
}
function numberFor(shape: Shape, n: number, choice: Choice): number {
  const all = [10 + n, n, 0.5, 1 + n, shape.minimum ?? 0, shape.maximum ?? 0, -1].filter((one) => holds(shape, one))
  return all[choice.branch(all.length)] ?? 1
}
function holds(shape: Shape, n: number): boolean {
  return (
    (shape.type !== 'integer' || Number.isInteger(n)) &&
    n >= (shape.minimum ?? Number.NEGATIVE_INFINITY) &&
    n <= (shape.maximum ?? Number.POSITIVE_INFINITY) &&
    n > (shape.exclusiveMinimum ?? Number.NEGATIVE_INFINITY) &&
    n < (shape.exclusiveMaximum ?? Number.POSITIVE_INFINITY)
  )
}

/** How a value is made where there is a choice. */
export interface Choice {
  readonly wants: () => boolean
  readonly branch: (count: number) => number
}
export class Maker {
  readonly #defs: Readonly<Record<string, Shape>>
  constructor(root: Shape) {
    this.#defs = root.$defs ?? {}
  }
  real(shape: Shape): Shape {
    const name = shape.$ref?.split('/').at(-1)
    return name === undefined ? shape : (this.#defs[name] ?? {})
  }
  make(given: Shape, choice: Choice, n = 0, depth = 0): unknown {
    if (depth > 14) return null
    const shape = this.real(given),
      branches = branchesOf(shape) ?? shape.allOf
    if (branches !== undefined) return this.make(branches[choice.branch(branches.length)] ?? {}, choice, n, depth + 1)
    if ('const' in shape) return shape.const
    if (shape.enum !== undefined) return shape.enum[choice.branch(shape.enum.length)]
    if (shape.type === 'object') return this.#fields(shape, choice, depth)
    if (shape.type === 'array') return this.#list(shape, choice, depth)
    if (shape.type === 'string') return textFor(shape, n)
    if (shape.type === 'number' || shape.type === 'integer') return numberFor(shape, n, choice)
    if (shape.type === 'boolean') return choice.wants()
    return shape.type === 'null' ? null : 'anything'
  }
  #fields({ properties = {}, required = [], additionalProperties }: Shape, choice: Choice, depth: number): Fields {
    const given = Object.entries(properties).flatMap(([name, shape], n) =>
      required.includes(name) || (depth < 8 && choice.wants())
        ? [[name, this.make(shape, choice, n % 3, depth + 1)]]
        : [],
    )
    const more = typeof additionalProperties === 'object' && depth < 8 && choice.wants()
    return Object.fromEntries([
      ...given,
      ...(more ? [['one', this.make(additionalProperties, choice, 0, depth + 1)]] : []),
    ])
  }
  #list({ prefixItems = [], items, minItems = 0, maxItems = 1000 }: Shape, choice: Choice, depth: number): unknown[] {
    const first = prefixItems.map((shape, n) => this.make(shape, choice, n, depth + 1)),
      wanted = Math.min(maxItems, Math.max(minItems, depth < 8 && choice.wants() ? first.length + 2 : 0))
    return items === false || items === undefined
      ? first
      : [...first, ...this.items(items, wanted - first.length, choice, first.length, depth + 1)]
  }
  items(shape: Shape, count: number, choice: Choice, from = 0, depth = 1): unknown[] {
    return Array.from({ length: Math.max(0, count) }, (_, n) => this.make(shape, choice, from + n, depth))
  }
  /** Whether a value is what the shape says, as far as it matters for choosing a branch. */
  fits(given: Shape, value: unknown): boolean {
    const shape = this.real(given),
      branches = branchesOf(shape)
    if (branches !== undefined) return branches.some((one) => this.fits(one, value))
    if ('const' in shape) return shape.const === value
    if (shape.enum !== undefined) return shape.enum.includes(value)
    if (shape.type === 'object') {
      const { properties = {}, required = [], additionalProperties } = shape
      return (
        isFields(value) &&
        required.every((name) => value[name] !== undefined) &&
        Object.entries(value).every(([name, one]) => {
          const inside = properties[name]
          return inside === undefined ? additionalProperties !== false : one === undefined || this.fits(inside, one)
        })
      )
    }
    if (shape.type === 'array') {
      const { items, prefixItems = [] } = shape
      return (
        Array.isArray(value) &&
        value.every((one, n) => {
          const inside = prefixItems[n] ?? items
          return inside === undefined || (inside !== false && this.fits(inside, one))
        })
      )
    }
    if (shape.type === 'string')
      return typeof value === 'string' && (shape.pattern === undefined || ruleOf(shape.pattern).test(value))
    if (shape.type === 'number' || shape.type === 'integer') return typeof value === 'number' && holds(shape, value)
    if (shape.type === 'boolean') return typeof value === 'boolean'
    return shape.type === 'null' ? value === null : true
  }
  /** The branch that a value is meant for. */
  chosen(given: Shape, value: unknown): Shape {
    const shape = this.real(given),
      branches = branchesOf(shape)
    if (branches === undefined) return shape
    const named = branches.find((one) => {
      const { properties = {} } = this.real(one)
      return (
        isFields(value) &&
        Object.entries(properties).some(([name, inside]) => 'const' in inside && inside.const === value[name]) &&
        Object.entries(properties).every(([name, inside]) => !('const' in inside) || inside.const === value[name])
      )
    })
    return this.chosen(branches.find((one) => this.fits(one, value)) ?? named ?? branches[0] ?? {}, value)
  }
}

/** The values that a schema may take, with none, all and some of what can be left out. */
export function made(root: Shape, seed: number, tries = 60): readonly unknown[] {
  const maker = new Maker(root),
    all: unknown[] = []
  for (let branch = 0; branch < 8; branch++)
    for (const wants of [false, true])
      all.push(maker.make(root, { wants: () => wants, branch: (count) => branch % count }))
  for (let at = 0; at < tries; at++) {
    const roll = dice(seed + at),
      often = [0.1, 0.3, 0.7][at % 3] ?? 0.5
    all.push(maker.make(root, { wants: () => roll() < often, branch: (count) => Math.floor(roll() * count) }))
  }
  return all
}

/** What is told about a value: where it has something, and what it chose where there is a choice. */
function* traits(value: unknown, at = ''): Iterable<string> {
  yield `${at}:${value === null ? 'null' : Array.isArray(value) ? 'list' : typeof value}`
  if (typeof value === 'boolean') yield `${at}=${value}`
  if (typeof value === 'string' && /^[a-z][A-Za-z-]{1,20}$/.test(value)) yield `${at}=${value}`
  if (Array.isArray(value)) for (const one of value.slice(0, 50)) yield* traits(one, `${at}[]`)
  else if (isFields(value)) for (const [name, one] of Object.entries(value)) yield* traits(one, `${at}.${name}`)
}
/** A few of many samples that show as much as all of them. */
export function varied(samples: readonly unknown[], most: number): readonly unknown[] {
  const rest = samples.map((sample) => ({ sample, traits: new Set(traits(sample)) })),
    seen = new Set<string>(),
    kept: unknown[] = []
  while (kept.length < most && rest.length > 0) {
    let best = 0,
      gain = -1
    for (const [n, one] of rest.entries()) {
      const fresh = one.traits.difference(seen).size
      if (fresh > gain) [best, gain] = [n, fresh]
    }
    const [taken] = rest.splice(best, 1)
    if (taken === undefined || gain === 0) break
    for (const trait of taken.traits) seen.add(trait)
    kept.push(taken.sample)
  }
  return kept
}
