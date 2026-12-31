import { type Schema, SchemaAST } from 'effect'
import {
  choicesOf,
  hasDefault,
  isClosed,
  isRewritten,
  type Literal,
  nameField,
  type Rule,
  rulesOf,
  saidOf,
  withoutUndefined,
} from './schema-parts.ts'

type Side = 'input' | 'output'
/** The parts of a printed schema that programs look into. */
export interface Printed {
  readonly [key: string]: unknown
  readonly type?: unknown
  readonly properties?: Readonly<Record<string, Printed>>
  readonly required?: readonly string[]
}
const escaped = (text: string): string => text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)
const said = new Set([
  'title',
  'description',
  'default',
  'examples',
  'deprecated',
  'readOnly',
  'writeOnly',
  'format',
  'pattern',
  'contentEncoding',
])
function wordsOf(ast: SchemaAST.AST): Printed {
  return Object.fromEntries(
    Object.entries(saidOf(ast)).filter(
      ([key, value]) => (said.has(key) || key.startsWith('x-')) && value !== undefined,
    ),
  )
}
const most = (a: unknown, b: unknown): number => Math.max(typeof a === 'number' ? a : -Infinity, Number(b)),
  least = (a: unknown, b: unknown): number => Math.min(typeof a === 'number' ? a : Infinity, Number(b))

function limits(ast: SchemaAST.AST, rules = rulesOf(ast)): Printed {
  const out: Record<string, unknown> = {},
    patterns: string[] = [],
    [small, big] = ast._tag === 'Arrays' ? ['minItems', 'maxItems'] : ['minLength', 'maxLength']
  for (const { id, by } of rules) {
    if (id === 'isMinLength' || id === 'isMinCodePoints')
      out[small] = most(out[small], by['minLength'] ?? by['minCodePoints'])
    if (id === 'isMaxLength' || id === 'isMaxCodePoints')
      out[big] = least(out[big], by['maxLength'] ?? by['maxCodePoints'])
    if (id === 'isBetweenLength' || id === 'isBetweenCodePoints') {
      out[small] = most(out[small], by['minimum'])
      out[big] = least(out[big], by['maximum'])
    }
    if (id === 'isInt') {
      out['type'] = 'integer'
      out['minimum'] = most(out['minimum'], Number.MIN_SAFE_INTEGER)
      out['maximum'] = least(out['maximum'], Number.MAX_SAFE_INTEGER)
    }
    if (id === 'isGreaterThanOrEqualTo') out['minimum'] = most(out['minimum'], by['minimum'])
    if (id === 'isLessThanOrEqualTo') out['maximum'] = least(out['maximum'], by['maximum'])
    if (id === 'isGreaterThan') out['exclusiveMinimum'] = most(out['exclusiveMinimum'], by['exclusiveMinimum'])
    if (id === 'isLessThan') out['exclusiveMaximum'] = least(out['exclusiveMaximum'], by['exclusiveMaximum'])
    if (id === 'isMultipleOf') out['multipleOf'] = by['divisor']
    if (id === 'isPattern') patterns.push(String(by['source']))
    if (id === 'isStartingWith') out['format'] = 'starts_with'
    if (id === 'isStartingWith') patterns.push(`^${escaped(String(by['startsWith']))}.*`)
  }
  if (typeof out['exclusiveMinimum'] === 'number') {
    if (out['exclusiveMinimum'] >= most(undefined, out['minimum'] ?? -Infinity)) delete out['minimum']
    else delete out['exclusiveMinimum']
  }
  if (typeof out['exclusiveMaximum'] === 'number') {
    if (out['exclusiveMaximum'] <= least(undefined, out['maximum'] ?? Infinity)) delete out['maximum']
    else delete out['exclusiveMaximum']
  }
  const [pattern, ...more] = new Set(patterns)
  return pattern === undefined
    ? out
    : more.length === 0
      ? { ...out, pattern }
      : { ...out, allOf: [pattern, ...more].map((one) => ({ pattern: one })) }
}
function oneOf(choices: readonly Literal[]): Printed {
  const [only] = choices,
    kinds = new Set(choices.map((c) => typeof c))
  if (choices.length === 1) return { type: typeof only, const: only }
  return { ...(kinds.size === 1 ? { type: [...kinds].join('') } : {}), enum: [...choices] }
}
function flatKinds(branches: readonly Printed[]): Printed {
  const kinds = branches.flatMap((b) =>
    Object.keys(b).length === 1 && (typeof b['type'] === 'string' || Array.isArray(b['type']))
      ? [b['type']].flat()
      : [undefined],
  )
  if (branches.length === 0 || kinds.includes(undefined)) return { anyOf: branches }
  const all = [...new Set(kinds)]
  return { type: all.length === 1 ? all[0] : all }
}

class Writing {
  readonly #side: Side
  readonly #root: SchemaAST.AST
  readonly #open = new Set<SchemaAST.AST>()
  readonly #names = new Map<SchemaAST.AST, string>()
  readonly defs: Record<string, Printed> = {}
  constructor(root: SchemaAST.AST, side: Side) {
    this.#root = root
    this.#side = side
  }
  of(ast: SchemaAST.AST): Printed {
    const outer = ast.encoding?.at(-1)?.to
    if (outer !== undefined && !hasDefault(ast) && this.#side === 'input' && !isRewritten(ast))
      return { ...this.of(outer), ...wordsOf(ast) }
    if (this.#open.has(ast)) return this.#again(ast)
    this.#open.add(ast)
    const own = { ...this.#itself(ast), ...wordsOf(ast) }
    this.#open.delete(ast)
    const name = this.#names.get(ast)
    if (name === undefined || ast === this.#root) return own
    this.defs[name] = own
    return { $ref: `#/$defs/${name}` }
  }
  #again(ast: SchemaAST.AST): Printed {
    if (ast === this.#root) return { $ref: '#' }
    const name = this.#names.get(ast) ?? `__schema${this.#names.size}`
    this.#names.set(ast, name)
    return { $ref: `#/$defs/${name}` }
  }
  #isAsked(ast: SchemaAST.AST): boolean {
    return ast._tag === 'Unknown' || (hasDefault(ast) ? this.#side === 'output' : !SchemaAST.isOptional(ast))
  }
  #fields(ast: SchemaAST.Objects): Printed {
    const required = ast.propertySignatures.filter(({ type }) => this.#isAsked(type)).map(({ name }) => String(name)),
      [open] = ast.indexSignatures
    if (ast.propertySignatures.length === 0 && open !== undefined)
      return { type: 'object', propertyNames: this.of(open.parameter), additionalProperties: this.of(open.type) }
    return {
      type: 'object',
      properties: Object.fromEntries(
        ast.propertySignatures.map(({ name, type }) => [
          String(name),
          { ...this.of(withoutUndefined(type)), ...wordsOf(type) },
        ]),
      ),
      ...(required.length === 0 ? {} : { required }),
      ...(isClosed(ast) || (open === undefined && this.#side === 'output') ? { additionalProperties: false } : {}),
      ...(open === undefined ? {} : { additionalProperties: this.of(open.type) }),
    }
  }
  #list(ast: SchemaAST.Arrays, rules: readonly Rule[]): Printed {
    const [others] = ast.rest,
      prefixItems = ast.elements.map((e) => this.of(e)),
      count = ast.elements.length
    if (count === 0 && others !== undefined) return { ...limits(ast, rules), type: 'array', items: this.of(others) }
    return {
      type: 'array',
      prefixItems,
      items: others === undefined ? false : this.of(others),
      minItems: count,
      ...(others === undefined ? { maxItems: count } : {}),
      ...limits(ast, rules),
    }
  }
  #union(ast: SchemaAST.Union): Printed {
    const inner = withoutUndefined(ast)
    if (inner !== ast) return this.of(inner)
    const branches = ast.types.map((one) => this.of(one))
    return nameField(ast) !== undefined ? { oneOf: branches } : flatKinds(branches)
  }
  /** `rules` are those of a value that is changed while it is read, before and after the change. */
  #itself(ast: SchemaAST.AST, rules = rulesOf(ast)): Printed {
    const [before] = ast.encoding ?? []
    if (before !== undefined && isRewritten(ast))
      return { ...this.#itself(before.to, [...rulesOf(before.to), ...rules]), ...wordsOf(before.to) }
    const choices = choicesOf(ast)
    if (choices !== undefined) return oneOf(choices)
    switch (ast._tag) {
      case 'String':
        return { type: 'string', ...limits(ast, rules) }
      case 'Number':
        return { type: 'number', ...limits(ast, rules) }
      case 'Boolean':
        return { type: 'boolean' }
      case 'Null':
        return { type: 'null' }
      case 'Never':
        return { not: {} }
      case 'Objects':
        return this.#fields(ast)
      case 'Arrays':
        return this.#list(ast, rules)
      case 'Union':
        return this.#union(ast)
      case 'Suspend':
        return this.of(ast.thunk())
      default:
        return {}
    }
  }
}
/** What agents and API documents read about a schema. */
export function jsonSchema(schema: Schema.Constraint, side: Side = 'output'): Printed {
  const writing = new Writing(schema.ast, side),
    root = writing.of(schema.ast)
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    ...root,
    ...(Object.keys(writing.defs).length === 0 ? {} : { $defs: writing.defs }),
  }
}
