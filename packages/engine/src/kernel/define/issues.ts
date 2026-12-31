import { Result, Schema, SchemaAST, SchemaTransformation } from 'effect'
import { isObject, isPlain } from './exactly.ts'
import {
  choicesOf,
  hasDefault,
  isClosed,
  isRewritten,
  nameField,
  type Rule,
  rulesOf,
  saidOf,
  withoutUndefined,
} from './schema-parts.ts'

export type Path = readonly PropertyKey[]
/** With `goesOn` the rules of the whole are still asked. With `goesOn: false` not even those about its length are. */
export type Issue = { readonly path: Path; readonly goesOn?: boolean } & (
  | { readonly kind: 'type'; readonly wanted: string; readonly given: string }
  | { readonly kind: 'value'; readonly values: readonly unknown[] }
  | { readonly kind: 'format'; readonly format: string; readonly pattern: string; readonly text: string }
  | { readonly kind: 'size'; readonly tooBig: boolean; readonly text: string }
  | { readonly kind: 'own' | 'says'; readonly text: string }
  | { readonly kind: 'unknown'; readonly keys: readonly string[] }
  | { readonly kind: 'none'; readonly branches: readonly (readonly Issue[])[]; readonly names?: readonly unknown[] }
)
/** What is wrong with a value, and the value as far as it could be read. */
interface Looked {
  readonly value: unknown
  readonly issues: readonly Issue[]
  readonly hasStopped?: true
}

const lengthOf = (value: unknown): number | undefined =>
  typeof value === 'string' ? [...value].length : Array.isArray(value) ? value.length : undefined
const kindOf = (value: unknown): string => {
  if (Number.isNaN(value)) return 'NaN'
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value === 'object' && Object.getPrototypeOf(value) !== Object.prototype && 'constructor' in value
    ? value.constructor.name
    : typeof value
}
const wrongType = (wanted: string, value: unknown, path: Path = []): Issue => ({
  kind: 'type',
  wanted,
  given: wanted === 'number' && typeof value === 'number' ? String(value) : kindOf(value),
  path,
})
const under = (key: PropertyKey, issues: readonly Issue[]): readonly Issue[] =>
  issues.map((issue) => ({ ...issue, path: [key, ...issue.path] }))
const isOver = (issues: readonly Issue[]): boolean => issues.some(({ goesOn }) => goesOn !== true)

const limits: Readonly<Record<string, readonly [name: string, sign: string, isMost: boolean]>> = {
  isMinLength: ['minLength', '>=', false],
  isMinCodePoints: ['minCodePoints', '>=', false],
  isMaxLength: ['maxLength', '<=', true],
  isMaxCodePoints: ['maxCodePoints', '<=', true],
  isGreaterThanOrEqualTo: ['minimum', '>=', false],
  isGreaterThan: ['exclusiveMinimum', '>', false],
  isLessThanOrEqualTo: ['maximum', '<=', true],
  isLessThan: ['exclusiveMaximum', '<', true],
}
const lengths: ReadonlySet<string> = new Set([
  'isMinLength',
  'isMaxLength',
  'isMinCodePoints',
  'isMaxCodePoints',
  'isBetweenLength',
  'isBetweenCodePoints',
])
const [ofText, ofList, ofNumber] = [
  ['string', 'have', ' characters'],
  ['array', 'have', ' items'],
  ['number', 'be', ''],
] as const
const tooBigFor = (value: unknown, sign: string, most: unknown, isBig: boolean): string => {
  const [of, verb, unit] = typeof value === 'string' ? ofText : Array.isArray(value) ? ofList : ofNumber
  return `Too ${isBig ? 'big' : 'small'}: expected ${of} to ${verb} ${sign}${String(most)}${unit}`
}
function sizeOf({ id, by }: Rule, value: unknown): readonly [isBig: boolean, text: string] | undefined {
  if (id === 'isInt') {
    const isBig = Number(value) > 0,
      most = isBig ? `<=${Number.MAX_SAFE_INTEGER}` : `>=${Number.MIN_SAFE_INTEGER}`
    return [isBig, `Too ${isBig ? 'big' : 'small'}: expected int to be ${most}`]
  }
  if (id === 'isBetweenLength' || id === 'isBetweenCodePoints') {
    const { minimum, maximum } = by,
      isBig = (lengthOf(value) ?? 0) > Number(maximum),
      sign = minimum === maximum ? 'exactly ' : isBig ? '<=' : '>='
    return [isBig, tooBigFor(value, sign, isBig ? maximum : minimum, isBig)]
  }
  const [name, sign, isBig] = limits[id] ?? []
  return name === undefined || sign === undefined || isBig === undefined
    ? undefined
    : [isBig, tooBigFor(value, sign, by[name], isBig)]
}
function broken(rule: Rule, value: unknown): Issue {
  const { id, by, said } = rule,
    own = typeof said['message'] === 'string' ? said['message'] : undefined,
    path = Array.isArray(said['at']) ? said['at'].map(String) : []
  if (id === 'isInt' && !Number.isInteger(value)) return { ...wrongType('int', value), goesOn: false }
  const size = sizeOf(rule, value)
  if (size !== undefined) return { kind: 'size', tooBig: size[0], text: own ?? size[1], path, goesOn: true }
  if (id === 'isPattern') {
    const pattern = `/${String(by['source'])}/${String(by['flags'])}`,
      format = typeof said['format'] === 'string' ? said['format'] : 'regex'
    return {
      kind: 'format',
      format,
      pattern,
      text: own ?? `Invalid string: must match pattern ${pattern}`,
      path,
      goesOn: true,
    }
  }
  if (id === 'isStartingWith')
    return {
      kind: 'says',
      text: own ?? `Invalid string: must start with "${String(by['startsWith'])}"`,
      path,
      goesOn: true,
    }
  if (id === 'isMultipleOf')
    return {
      kind: 'says',
      text: own ?? `Invalid number: must be a multiple of ${String(by['divisor'])}`,
      path,
      goesOn: true,
    }
  return { kind: 'own', text: own ?? 'Invalid input', path, goesOn: true }
}
function afterRules(ast: SchemaAST.AST, read: Looked): Looked {
  let { issues } = read
  for (const rule of rulesOf(ast)) {
    if (rule.id === 'isFinite') continue
    const isAsked = lengths.has(rule.id)
      ? lengthOf(read.value) !== undefined && read.hasStopped !== true && issues.every(({ goesOn }) => goesOn !== false)
      : read.hasStopped !== true && !isOver(issues)
    if (isAsked && !rule.holds(read.value)) issues = [...issues, broken(rule, read.value)]
  }
  return { ...read, issues }
}

function inFields(ast: SchemaAST.Objects, value: unknown): Looked {
  const known = new Set<PropertyKey>(ast.propertySignatures.map(({ name }) => name)),
    [open] = ast.indexSignatures,
    isNamed = known.size === 0 && open !== undefined
  if (!isObject(value) || (isNamed && !isPlain(value)))
    return { value, issues: [wrongType(isNamed ? 'record' : 'object', value)] }
  const read: [PropertyKey, unknown][] = [],
    issues: Issue[] = [],
    look = (key: PropertyKey, one: Looked): void => {
      issues.push(...under(key, one.issues))
      read.push([key, one.value])
    }
  for (const { name, type } of ast.propertySignatures) {
    const isThere = name in value
    if (!isThere && !hasDefault(type) && SchemaAST.isOptional(type)) continue
    const one = lookAt(type, value[name])
    if (isThere || hasDefault(type) || one.issues.length > 0) look(name, one)
    else issues.push(wrongType('nonoptional', undefined, [name]))
  }
  const others = Object.keys(value).filter((key) => !known.has(key))
  if (isClosed(ast) && others.length > 0) issues.push({ kind: 'unknown', keys: others, path: [], goesOn: true })
  if (open !== undefined)
    for (const key of others.filter((name) => name !== '__proto__'))
      if (lookAt(open.parameter, key).issues.length > 0)
        issues.push({ kind: 'says', text: 'Invalid key in record', path: [key] })
      else look(key, lookAt(open.type, value[key]))
  return { value: Object.fromEntries(read), issues }
}

const size = (tooBig: boolean, count: number): Issue => ({
  kind: 'size',
  tooBig,
  text: tooBigFor([], tooBig ? '<=' : '>=', count, tooBig),
  path: [],
})
function inList(ast: SchemaAST.Arrays, value: unknown): Looked {
  const { elements, rest } = ast,
    [others] = rest,
    count = elements.length
  if (!Array.isArray(value)) return { value, issues: [wrongType(count > 0 ? 'tuple' : 'array', value)] }
  const list: readonly unknown[] = value
  if (count === 0) {
    const long = rulesOf(ast).find((rule) => lengths.has(rule.id) && !rule.holds(list) && sizeOf(rule, list)?.[0])
    if (long !== undefined) return { value, issues: [{ ...broken(long, list), goesOn: false }], hasStopped: true }
  }
  if (others === undefined && list.length < count) return { value, issues: [size(false, count)] }
  const read = Array.from({ length: Math.max(list.length, count) }, (_, n) => {
    const one = elements[n] ?? others
    return one === undefined ? undefined : lookAt(one, list[n])
  })
  return {
    value: read.flatMap((one) => (one === undefined ? [] : [one.value])),
    issues: [
      ...(others === undefined && list.length > count ? [size(true, count)] : []),
      ...read.flatMap((one, n) => (one === undefined ? [] : under(n, one.issues))),
    ],
  }
}

interface Named {
  readonly is: readonly unknown[]
  readonly ast: SchemaAST.AST
}
const namedBy = (ast: SchemaAST.AST, field: string): readonly Named[] =>
  ast._tag === 'Union'
    ? ast.types.flatMap((one) => namedBy(one, field))
    : ast._tag !== 'Objects'
      ? []
      : ast.propertySignatures.flatMap(({ name, type }) => (name === field ? [{ is: choicesOf(type) ?? [], ast }] : []))
function byName(ast: SchemaAST.Union, field: string, value: unknown): Looked {
  if (!isObject(value)) return { value, issues: [wrongType('object', value)] }
  const shapes = ast.types.map((one) => ({ one, is: namedBy(one, field).flatMap(({ is }) => is) })),
    fitting = shapes.find(({ is }) => is.includes(value[field]))
  return fitting === undefined
    ? { value, issues: [{ kind: 'none', branches: [], names: shapes.flatMap(({ is }) => is), path: [field] }] }
    : lookAt(fitting.one, value)
}
function inUnion(ast: SchemaAST.Union, value: unknown): Looked {
  const inner = withoutUndefined(ast),
    [first, last, ...more] = ast.types,
    field = nameField(ast)
  if (inner !== ast) return lookAt(inner, value)
  if (first !== undefined && last?._tag === 'Null' && more.length === 0) return lookAt(first, value)
  if (field !== undefined) return byName(ast, field, value)
  const branches = ast.types.map((one) => lookAt(one, value)),
    near = branches.filter(({ issues, hasStopped }) => hasStopped !== true && !isOver(issues)),
    [only] = near.length === 1 ? near : branches
  return only !== undefined && (near.length === 1 || branches.length === 1)
    ? only
    : { value, issues: [{ kind: 'none', branches: branches.map(({ issues }) => issues), path: [] }] }
}

const names: Readonly<Record<string, string>> = {
  String: 'string',
  Number: 'number',
  Boolean: 'boolean',
  Null: 'null',
  Undefined: 'undefined',
  Never: 'never',
  TemplateLiteral: 'string',
}
const schemaOf = (ast: SchemaAST.AST): Schema.Codec<unknown> => Schema.make<Schema.Codec<unknown>>(ast)
function itself(ast: SchemaAST.AST, value: unknown): Looked {
  const choices = choicesOf(ast)
  if (choices !== undefined)
    return { value, issues: choices.some((one) => one === value) ? [] : [{ kind: 'value', values: choices, path: [] }] }
  switch (ast._tag) {
    case 'Objects':
      return inFields(ast, value)
    case 'Arrays':
      return inList(ast, value)
    case 'Union':
      return inUnion(ast, value)
    case 'Suspend':
      return lookAt(ast.thunk(), value)
    default: {
      const isFitting =
          Result.isSuccess(Schema.decodeUnknownResult(Schema.toType(schemaOf(ast)), { disableChecks: true })(value)) &&
          (ast._tag !== 'Number' || Number.isFinite(value)),
        name = names[ast._tag] ?? saidOf(ast)['wanted']
      if (isFitting) return { value, issues: [] }
      return {
        value,
        issues: [
          typeof name === 'string'
            ? wrongType(name, value)
            : { kind: 'own', text: 'Invalid input', path: [], goesOn: true },
        ],
      }
    }
  }
}
function turned({ transformation }: SchemaAST.Link, value: unknown): Result.Result<unknown, unknown> {
  if (!SchemaTransformation.isTransformation(transformation)) return Result.succeed(value)
  const turning = Schema.Unknown.pipe(Schema.decodeTo(Schema.Unknown, transformation))
  return Schema.decodeUnknownResult(schemaOf(turning.ast))(value)
}
function lookAt(ast: SchemaAST.AST, given: unknown): Looked {
  const read = Schema.decodeUnknownResult(schemaOf(ast))(given)
  if (Result.isSuccess(read)) return { value: read.success, issues: [] }
  let value = given,
    issues: readonly Issue[] = []
  for (const link of (ast.encoding ?? []).toReversed()) {
    const before = lookAt(link.to, value),
      rewrites = link === ast.encoding?.[0] && isRewritten(ast)
    issues = [...issues, ...before.issues]
    if (rewrites && (before.hasStopped === true || isOver(issues))) return afterRules(ast, { ...before, issues })
    if (!rewrites && (before.hasStopped === true || issues.some(({ kind }) => kind !== 'unknown')))
      return { ...before, issues, hasStopped: true }
    const next = turned(link, before.value)
    if (Result.isFailure(next))
      return { value, issues: [...issues, { kind: 'own', text: 'Invalid input', path: [] }], hasStopped: true }
    value = next.success
  }
  const own = itself(ast, value)
  return afterRules(ast, { ...own, issues: [...issues, ...own.issues] })
}
/** What is wrong with a value that a schema refuses, in the order of its fields. */
export const issuesOf = (schema: Schema.Constraint, given: unknown): readonly Issue[] =>
  lookAt(schema.ast, given).issues
