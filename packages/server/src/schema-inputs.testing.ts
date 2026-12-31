/**
 * Inputs for a schema, made from its JSON Schema and from inputs that it takes: right ones, and the same with one thing
 * in it changed in every way that can matter. The same schema and samples always give the same inputs.
 */
import { branchesOf, dice, type Fields, isFields, Maker, type Shape } from './schema-values.testing.ts'

export interface Input {
  readonly what: string
  readonly input: unknown
}
type Path = readonly (string | number)[]

const gone: unique symbol = Symbol('gone')
export interface Change {
  readonly path: Path
  readonly what: string
  readonly to: (now: unknown) => unknown
}
export function changed(value: unknown, [step, ...rest]: Path, to: Change['to']): unknown {
  if (step === undefined) return to(value)
  if (Array.isArray(value))
    return value.flatMap((one: unknown, n) => {
      const next = n === step ? changed(one, rest, to) : one
      return next === gone ? [] : [next]
    })
  if (!isFields(value)) return value
  const names = step in value ? Object.keys(value) : [...Object.keys(value), String(step)]
  return Object.fromEntries(
    names.flatMap((name) => {
      const next = name === String(step) ? changed(value[name], rest, to) : value[name]
      return next === gone ? [] : [[name, next]]
    }),
  )
}
class Made {
  readonly id = 'b_1'
}
const reversed = (value: Fields): Fields => Object.fromEntries(Object.entries(value).toReversed())
const withProto = (value: Fields): Fields => {
  const copy = { ...value }
  Object.defineProperty(copy, '__proto__', { value: { odd: 1 }, enumerable: true, configurable: true, writable: true })
  return copy
}
const oddTexts = [
  '',
  ' ',
  '\n',
  'other words',
  '\u0000',
  '\ud800',
  '__proto__',
  'constructor',
  'b_2',
  'b_',
  'b_1/r_1',
  '#FFF',
  '#1F5EFF',
  '2026-02-29',
  '2024-02-29',
  '2026-13-01',
  'http://a.b',
  'javascript:alert(1)',
  'mailto:a@b.c',
  '=1+1',
  '12',
  'true',
  '👨‍👩‍👧',
]
const oddNumbers = [
  0,
  -0,
  1,
  -1,
  0.1,
  0.5,
  1.0001,
  -12.5,
  99,
  100,
  101,
  360,
  360.5,
  -361,
  1000,
  1000.5,
  1001,
  1_000_000,
  1_000_001,
  17_592_186_044_416,
  17_592_186_044_417,
  2 ** 53 - 1,
  2 ** 53,
  -(2 ** 53),
  1e300,
  5e-324,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  Number.NEGATIVE_INFINITY,
]
const wrong: readonly unknown[] = [null, undefined, 'other words', 7, true, [], {}]
const shown = (value: unknown): string =>
  typeof value === 'string'
    ? value.length > 20
      ? `text of ${value.length}`
      : JSON.stringify(value)
    : typeof value === 'object' && value !== null
      ? Array.isArray(value)
        ? 'a list'
        : 'an object'
      : Object.is(value, -0)
        ? '-0'
        : String(value)
const isList = Array.isArray as (value: unknown) => value is readonly unknown[]

export interface Depth {
  /** Shapes that were tried in full already, with their names. They get only a few changes when they come again. */
  readonly seen: Set<string>
  /** The name of the whole. */
  readonly name: string
  /** How many names before a shape make it another one. A JSON Schema does not tell of every rule, but the names do. */
  readonly names: number
  /** How much of what is long there is: the longest text, and the longest list. */
  readonly longestText: number
  readonly longestList: number
}
class Changes {
  readonly #maker: Maker
  readonly #depth: Depth
  readonly #texts = new WeakMap<object, string>()
  readonly #long = new Set<string>()
  constructor(root: Shape, depth: Depth) {
    this.#maker = new Maker(root)
    this.#depth = depth
  }
  #isNew(shape: Shape, at: string): boolean {
    const text = this.#texts.get(shape) ?? JSON.stringify(shape)
    this.#texts.set(shape, text)
    const key = `${at}${text}`
    if (this.#depth.seen.has(key)) return false
    this.#depth.seen.add(key)
    return true
  }
  *of(given: Shape, value: unknown, path: Path = []): Iterable<Change> {
    const shape = this.#maker.chosen(given, value),
      whole = this.#maker.real(given),
      named = [this.#depth.name, ...path.filter((step) => typeof step === 'string')]
        .slice(-this.#depth.names)
        .join('.'),
      isNew = this.#isNew(whole, `${named} `),
      set = (to: unknown): Change => ({ path, what: shown(to), to: () => to })
    if (path.length > 0) yield { path, what: 'gone', to: () => gone }
    yield* (isNew ? wrong : wrong.slice(0, 4)).map(set)
    if (isNew)
      for (const branch of branchesOf(whole) ?? [])
        for (const wants of [false, true])
          yield { ...set(this.#maker.make(branch, { wants: () => wants, branch: () => 0 })), what: 'another branch' }
    const isFull = this.#isNew(shape, `${named} chosen `)
    if (typeof value === 'string') yield* this.#text(shape, value, isFull).map(set)
    if (typeof value === 'number') yield* this.#number(shape, isFull).map(set)
    if (typeof value === 'boolean') yield set(!value)
    if (isList(value)) yield* this.#list(shape, value, path, isFull)
    else if (isFields(value)) yield* this.#fields(shape, value, path, isFull)
  }
  #text(shape: Shape, value: string, isFull: boolean): readonly unknown[] {
    const choices = shape.enum ?? ('const' in shape ? [shape.const] : undefined)
    if (choices !== undefined)
      return [...(isFull ? choices : choices.slice(0, 2)), `${value} `, value.toUpperCase(), '', [value]]
    const { minLength, maxLength } = shape,
      limits = [minLength, maxLength].flatMap((limit) => (limit === undefined ? [] : [limit - 1, limit, limit + 1])),
      filled = (length: number) => (value.length > 0 && value.length <= length ? value : 'a').padEnd(length, 'a'),
      isRare = (length: number) => length > 100_000,
      long = limits
        .filter((length) => length >= 0 && length <= this.#depth.longestText)
        .filter((length) => !isRare(length) || !this.#long.has(String(length)))
    for (const length of long.filter(isRare)) this.#long.add(String(length))
    const atLimit = long.map(filled),
      pairs =
        maxLength !== undefined && maxLength <= 5000 ? ['😀'.repeat(maxLength / 2), '😀'.repeat(maxLength / 2 + 1)] : []
    if (!isFull) return ['', ...atLimit.slice(-1), `${value}\ud800`]
    const around = [
      `${value} `,
      ` ${value}`,
      `\t${value}\r\n`,
      `${value}\n`,
      `${value}\ud800`,
      `${value}é😀`,
      value.toUpperCase(),
    ]
    return [...oddTexts, ...around, ...atLimit, ...pairs]
  }
  #number(shape: Shape, isFull: boolean): readonly unknown[] {
    const limits = [shape.minimum, shape.maximum, shape.exclusiveMinimum, shape.exclusiveMaximum]
      .filter((limit) => limit !== undefined)
      .flatMap((limit) => [limit - 1, limit - 0.001, limit, limit + 0.001, limit + 1])
    return isFull ? [...oddNumbers, ...limits, '12', [1]] : [-1, 0.5, Number.NaN, ...limits.slice(-1)]
  }
  *#list(shape: Shape, value: readonly unknown[], path: Path, isFull: boolean): Iterable<Change> {
    const { prefixItems = [], maxItems, minItems } = shape,
      items = shape.items === false ? undefined : shape.items,
      set = (what: string, to: unknown): Change => ({ path, what, to: () => to }),
      plain = { wants: () => false, branch: () => 0 }
    if (value.length > 0) {
      yield set('the first one twice', [value[0], ...value])
      yield set('one less', value.slice(1))
    }
    if (isFull) {
      yield set('turned around', value.toReversed())
      yield set('with nothing in it', [...value, undefined])
      yield set('with null in it', [...value, null])
      yield set('with holes', Object.assign([...value], { length: value.length + 2 }))
      yield set('an object like a list', { ...value, length: value.length })
      yield set('the first one alone', value[0])
    }
    if (items !== undefined) {
      const limits = [minItems, maxItems].flatMap((limit) => (limit === undefined ? [] : [limit - 1, limit, limit + 1]))
      for (const length of limits) {
        const isRare = length > 200
        if (length < 0 || length > this.#depth.longestList || (isRare && this.#long.has(`list ${length}`))) continue
        if (isRare) this.#long.add(`list ${length}`)
        if (!isFull && length !== limits.at(-1)) continue
        const more = this.#maker.items(items, length - value.length, plain, value.length)
        yield set(`${length} of them`, [...value.slice(0, length), ...more])
        if (value.length > 0)
          yield set(
            `${length} times the same`,
            Array.from({ length }, () => value[0]),
          )
      }
    }
    for (const [n, one] of value.slice(0, 4).entries()) {
      const inside = prefixItems[n] ?? items
      yield* this.of(inside ?? {}, one, [...path, n])
    }
  }
  *#fields(shape: Shape, value: Fields, path: Path, isFull: boolean): Iterable<Change> {
    const { properties = {}, additionalProperties } = shape,
      set = (what: string, to: unknown): Change => ({ path, what, to: () => to })
    yield set('with one unknown', { ...value, more: 1 })
    if (isFull) {
      yield set('with two unknown', { zebra: 1, ...value, more: undefined })
      yield set('turned around', reversed(value))
      yield set('without a prototype', Object.assign(Object.create(null), value))
      yield set('made by a class', Object.assign(new Made(), value))
      yield set('with __proto__', withProto(value))
      yield set('with constructor', { ...value, constructor: 'odd', toString: 1 })
      yield set('frozen', Object.freeze({ ...value }))
      yield set('in a list', [value])
      yield set('a date', new Date(0))
      yield set('a map', new Map([['id', 1]]))
    }
    for (const [name, inside] of Object.entries(properties)) {
      const at = [...path, name],
        plain = this.#maker.make(inside, { wants: () => false, branch: () => 0 })
      if (Object.hasOwn(value, name)) yield* this.of(inside, value[name], at)
      else {
        yield { path: at, what: 'filled in', to: () => plain }
        yield* this.of(inside, plain, at)
      }
    }
    for (const [name, one] of Object.entries(value))
      if (!Object.hasOwn(properties, name))
        yield* this.of(typeof additionalProperties === 'object' ? additionalProperties : {}, one, [...path, name])
  }
}
const nameOf = (path: Path): string => (path.length === 0 ? 'all' : path.join('.'))

export interface Wish extends Depth {
  readonly seed: number
  /** At most so many changes of one thing, over all samples. */
  readonly most: number
  readonly pairs: number
}
export function* corpus(root: Shape, samples: readonly unknown[], wish: Wish): Iterable<Input> {
  const { seed, most, pairs } = wish,
    roll = dice(seed)
  for (const [n, input] of samples.entries()) yield { what: `sample ${n}`, input }
  const changes = new Changes(root, wish)
  const all = samples.flatMap((sample, n) =>
    Array.from(changes.of(root, sample), (change) => ({ sample, n, ...change })),
  )
  const every = all.length / most
  for (const [at, { sample, n, path, what, to }] of all.entries())
    if (every <= 1 || Math.floor(at / every) !== Math.floor((at - 1) / every))
      yield { what: `sample ${n}, ${nameOf(path)}: ${what}`, input: changed(sample, path, to) }
  const by = Map.groupBy(all, ({ n }) => n)
  for (let made = 0; made < pairs && all.length > 0; made++) {
    const [first = []] = [by.get(made % samples.length)],
      count = made % 4 === 0 ? 6 : 2,
      picked = Array.from({ length: count }, () => first[Math.floor(roll() * first.length)]).filter(
        (one) => one !== undefined && one.path.length > 0,
      )
    let input = samples[made % samples.length]
    const what: string[] = []
    for (const one of picked) {
      if (one === undefined) continue
      input = changed(input, one.path, one.to)
      what.push(`${nameOf(one.path)}: ${one.what}`)
    }
    yield { what: `sample ${made % samples.length}, ${what.join(' and ')}`, input }
  }
}
